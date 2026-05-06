import { NextResponse } from "next/server";

import { AppError, transcribeAudio } from "@/lib/qwen";

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const audio = formData.get("audio");

    if (!(audio instanceof File)) {
      return NextResponse.json({ error: "没有收到音频文件" }, { status: 400 });
    }

    const text = await transcribeAudio(audio);
    return NextResponse.json({ text });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "语音转文字失败",
      },
      { status: 500 },
    );
  }
}
