# Qwen Smart Inventory

一个使用 Qwen API Key 的轻量家庭物品记录项目，支持：

- 文本录入物品
- 语音转文字
- 自然语言查询物品位置
- Supabase 单表存储

## 技术栈

- Next.js
- Qwen OpenAI-compatible Chat API
- Qwen ASR
- Supabase Postgres

## 启动

1. 在 Supabase 新建项目。
2. 执行 [supabase/schema.sql](./supabase/schema.sql)。
3. 复制 `.env.example` 为 `.env.local`，填入 Qwen 和 Supabase 配置。
4. 安装依赖：

```powershell
npm install
```

5. 启动项目：

```powershell
npm run dev
```

## 默认配置

- 默认使用北京区兼容接口：`https://dashscope.aliyuncs.com/compatible-mode/v1`
- 默认文本模型：`qwen-plus`
- 默认语音模型：`qwen3-asr-flash`

如果你使用的是其他区域的 API Key，需要同步修改 `QWEN_BASE_URL`。
