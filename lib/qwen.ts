import { ProxyAgent, fetch } from "undici";

import {
  inventorySaveSchema,
  querySchema,
  type InventorySave,
  type QueryIntent,
} from "@/lib/schema";

function getApiKey() {
  const apiKey = process.env.DASHSCOPE_API_KEY ?? process.env.QWEN_API_KEY;

  if (!apiKey) {
    throw new Error("Missing DASHSCOPE_API_KEY or QWEN_API_KEY");
  }

  return apiKey;
}

function getBaseUrl() {
  return process.env.QWEN_BASE_URL ?? "https://dashscope.aliyuncs.com/compatible-mode/v1";
}

function getTextModel() {
  return process.env.QWEN_TEXT_MODEL ?? "qwen-plus";
}

function getAsrModel() {
  return process.env.QWEN_ASR_MODEL ?? "qwen3-asr-flash";
}

function getProxyUrl() {
  return (
    process.env.QWEN_PROXY_URL ??
    process.env.HTTPS_PROXY ??
    process.env.HTTP_PROXY ??
    process.env.ALL_PROXY ??
    null
  );
}

export class AppError extends Error {
  status: number;

  constructor(message: string, status = 500) {
    super(message);
    this.name = "AppError";
    this.status = status;
  }
}

function getTimeoutSignal() {
  return AbortSignal.timeout(120_000);
}

function toErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error) {
    return error.message;
  }

  return fallback;
}

function normalizeApiError(status: number, message: string, action: string) {
  const normalized = message.toLowerCase();

  if (status === 401) {
    return new AppError(`Qwen 认证失败，暂时无法${action}。请检查 DASHSCOPE_API_KEY。`, 401);
  }

  if (status === 403) {
    return new AppError(`Qwen 拒绝了这次请求，暂时无法${action}。`, 403);
  }

  if (status === 429) {
    if (normalized.includes("quota") || normalized.includes("bill") || normalized.includes("余额")) {
      return new AppError(`Qwen 额度不足，暂时无法${action}。请检查账号余额或计费设置。`, 429);
    }

    return new AppError(`Qwen 请求过于频繁，暂时无法${action}，请稍后再试。`, 429);
  }

  return new AppError(`调用 Qwen ${action}失败: ${message}`, status || 500);
}

async function qwenFetch(path: string, body: unknown) {
  const apiKey = getApiKey();
  const baseUrl = getBaseUrl();
  const proxyUrl = getProxyUrl();
  const proxyAgent = proxyUrl ? new ProxyAgent(proxyUrl) : undefined;

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      dispatcher: proxyAgent,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: getTimeoutSignal(),
    });

    const payload = (await response.json()) as Record<string, unknown>;

    if (!response.ok) {
      const error = payload.error as
        | {
            message?: string;
          }
        | undefined;

      throw normalizeApiError(
        response.status,
        error?.message ?? "Unknown API error",
        "请求",
      );
    }

    return payload;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    if (error instanceof Error && error.name === "TimeoutError") {
      throw new AppError("调用 Qwen 超时，请稍后重试。", 504);
    }

    throw new AppError(`调用 Qwen 失败: ${toErrorMessage(error, "未知错误")}`, 500);
  }
}

function safeParseJson(raw: string) {
  const trimmed = raw.trim();
  const codeFenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const jsonText = codeFenceMatch ? codeFenceMatch[1].trim() : trimmed;
  return JSON.parse(jsonText);
}

function extractMessageContent(payload: Record<string, unknown>) {
  const choices = payload.choices as Array<{
    message?: {
      content?: string;
    };
  }>;

  return choices?.[0]?.message?.content ?? "";
}

async function runStructuredJsonPrompt<T>(
  systemPrompt: string,
  userText: string,
  action: string,
  parse: (value: unknown) => T,
) {
  const payload = await qwenFetch("/chat/completions", {
    model: getTextModel(),
    messages: [
      {
        role: "system",
        content: systemPrompt,
      },
      {
        role: "user",
        content: userText,
      },
    ],
    response_format: {
      type: "json_object",
    },
  });

  const content = extractMessageContent(payload);

  try {
    return parse(safeParseJson(content));
  } catch (error) {
      console.error(`[qwen.${action}] Invalid JSON output`, {
      proxyUrl: getProxyUrl(),
      content,
      error,
    });

    throw new AppError(`Qwen ${action}结果格式异常，请重试。`, 502);
  }
}

export async function parseInventoryInput(text: string): Promise<InventorySave> {
  return runStructuredJsonPrompt(
    [
      "你是家庭物品录入助手。",
      "请把用户输入解析成 JSON。",
      '必须返回 JSON，且字段结构固定为: {"intent":"add_items","room":string|null,"location_detail":string|null,"note":string|null,"items":[{"name":string,"category":string|null,"quantity":number,"unit":string|null,"room":string|null,"location_detail":string|null,"note":string|null,"aliases":string[]|null}]}。',
      "只处理新增物品，不要编造信息。",
      "quantity 默认是 1。",
      "category 字段始终填 null，不要推断或补全分类，分类由用户在网页里手动维护。",
      "可以提取 room 和 location_detail，但不要编造；如果用户没有明确提到就填 null。",
      "没有的信息请填 null；aliases 没有则填空数组或 null。",
      "不要输出 JSON 以外的任何文字。",
    ].join("\n"),
    text,
    "parseInventoryInput",
    (value) => inventorySaveSchema.parse(value),
  );
}

export async function parseQueryInput(text: string): Promise<QueryIntent> {
  return runStructuredJsonPrompt(
    [
      "你是家庭物品查询助手。",
      "请把用户输入解析成 JSON。",
      '必须返回 JSON，且字段结构固定为: {"intent":"find_item","item_name":string|null,"room":string|null}。',
      "只提取查询意图，不要回答位置。",
      "不要输出 JSON 以外的任何文字。",
    ].join("\n"),
    text,
    "parseQueryInput",
    (value) => querySchema.parse(value),
  );
}

function arrayBufferToBase64(buffer: ArrayBuffer) {
  return Buffer.from(buffer).toString("base64");
}

export async function transcribeAudio(file: File) {
  try {
    const base64 = arrayBufferToBase64(await file.arrayBuffer());
    const mimeType = file.type || "audio/webm";
    const dataUri = `data:${mimeType};base64,${base64}`;

    const payload = await qwenFetch("/chat/completions", {
      model: getAsrModel(),
      messages: [
        {
          role: "system",
          content: [
            {
              type: "text",
              text: "这是一个家庭物品记录应用，请尽量准确识别中文房间名、物品名、数量和位置。",
            },
          ],
        },
        {
          role: "user",
          content: [
            {
              type: "input_audio",
              input_audio: {
                data: dataUri,
              },
            },
          ],
        },
      ],
      asr_options: {
        language: "zh",
        enable_itn: false,
      },
    });

    const choices = payload.choices as Array<{
      message?: {
        content?: string;
      };
    }>;

    const text = choices?.[0]?.message?.content?.trim();

    if (!text) {
      throw new AppError("Qwen 没有返回可用的转写结果。", 502);
    }

    return text;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    throw new AppError(`语音转文字失败: ${toErrorMessage(error, "未知错误")}`, 500);
  }
}
