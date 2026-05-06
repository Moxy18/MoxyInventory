import { NextResponse } from "next/server";

import { AppError, parseInventoryInput } from "@/lib/qwen";
import { supabaseAdmin } from "@/lib/supabase";
import { attachWardrobeImageUrls } from "@/lib/wardrobe-storage";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { text?: string };
    const text = body.text?.trim();

    if (!text) {
      return NextResponse.json({ error: "请输入要保存的内容" }, { status: 400 });
    }

    const parsed = await parseInventoryInput(text);

    if (!parsed || parsed.intent !== "add_items" || parsed.items.length === 0) {
      return NextResponse.json(
        {
          error: "这句话没有解析出可保存的衣物，请换个说法再试。",
          parsed,
        },
        { status: 400 },
      );
    }

    const inputBatchId = crypto.randomUUID();

    const rows = parsed.items.map((item) => ({
      name: item.name,
      category: null,
      categories: [],
      quantity: item.quantity,
      unit: item.unit ?? null,
      room: item.room ?? parsed.room ?? null,
      location_detail: item.location_detail ?? parsed.location_detail ?? null,
      note: item.note ?? parsed.note ?? null,
      aliases: item.aliases ?? [],
      raw_input: text,
      input_batch_id: inputBatchId,
      image_path: null,
    }));

    const { data, error } = await supabaseAdmin
      .from("wardrobe_items")
      .insert(rows)
      .select("*");

    if (error) {
      return NextResponse.json(
        { error: `保存到数据库失败: ${error.message}` },
        { status: 500 },
      );
    }

    return NextResponse.json({
      mode: "save",
      message: `已保存 ${rows.length} 条衣柜记录：${rows.map((row) => row.name).join("、")}`,
      saved: attachWardrobeImageUrls(data ?? []),
      parsed,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "保存失败",
      },
      { status: 500 },
    );
  }
}
