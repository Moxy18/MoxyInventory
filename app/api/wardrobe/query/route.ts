import { NextResponse } from "next/server";

import { AppError, parseQueryInput } from "@/lib/qwen";
import { supabaseAdmin } from "@/lib/supabase";
import { attachWardrobeImageUrl } from "@/lib/wardrobe-storage";

function buildAnswer(item: {
  name: string;
  category: string | null;
  room: string | null;
  location_detail: string | null;
  quantity: number;
  unit: string | null;
  note: string | null;
}) {
  const room = item.room ?? "未记录房间";
  const detail = item.location_detail ?? "未记录具体位置";
  const quantity = `${item.quantity}${item.unit ?? "件"}`;
  const category = item.category ? `，分类是 ${item.category}` : "";
  const note = item.note ? `，备注：${item.note}` : "";

  return `${item.name}${category} 在 ${room}，位置是 ${detail}，当前记录数量 ${quantity}${note}`;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { text?: string };
    const text = body.text?.trim();

    if (!text) {
      return NextResponse.json({ error: "请输入要查询的内容" }, { status: 400 });
    }

    const parsed = await parseQueryInput(text);

    if (!parsed || parsed.intent !== "find_item" || !parsed.item_name) {
      return NextResponse.json(
        {
          error: "这句话里没有识别出具体衣物，请换一种说法再试。",
          parsed,
        },
        { status: 400 },
      );
    }

    let query = supabaseAdmin
      .from("wardrobe_items")
      .select("*")
      .limit(1)
      .order("updated_at", { ascending: false });

    if (parsed.room) {
      query = query.eq("room", parsed.room);
    }

    const { data, error } = await query.ilike("name", `%${parsed.item_name}%`);

    if (error) {
      return NextResponse.json(
        { error: `查询数据库失败: ${error.message}` },
        { status: 500 },
      );
    }

    let item = data?.[0] ?? null;

    if (!item) {
      const aliasSearch = await supabaseAdmin
        .from("wardrobe_items")
        .select("*")
        .contains("aliases", [parsed.item_name])
        .limit(1)
        .order("updated_at", { ascending: false });

      if (aliasSearch.error) {
        return NextResponse.json(
          { error: `查询别名失败: ${aliasSearch.error.message}` },
          { status: 500 },
        );
      }

      item = aliasSearch.data?.[0] ?? null;
    }

    if (!item) {
      return NextResponse.json({
        mode: "query",
        message: `暂时没找到“${parsed.item_name}”的衣柜记录。`,
        item: null,
        parsed,
      });
    }

    return NextResponse.json({
      mode: "query",
      message: buildAnswer(item),
      item: attachWardrobeImageUrl(item),
      parsed,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "查询失败",
      },
      { status: 500 },
    );
  }
}
