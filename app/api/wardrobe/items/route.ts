import { NextResponse } from "next/server";

import { normalizeInventoryItem, searchInventoryItems } from "@/lib/search";
import { supabaseAdmin } from "@/lib/supabase";
import { attachWardrobeImageUrls } from "@/lib/wardrobe-storage";

const PAGE_SIZE = 50;

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const keyword = searchParams.get("q")?.trim() ?? "";

    const query = supabaseAdmin
      .from("wardrobe_items")
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false });

    const { data, error, count } = keyword
      ? await query
      : await query.range(0, PAGE_SIZE - 1);

    if (error) {
      return NextResponse.json(
        { error: `读取衣柜列表失败: ${error.message}` },
        { status: 500 },
      );
    }

    const searchedItems = keyword
      ? searchInventoryItems(data ?? [], keyword)
      : (data ?? []).map((item) => normalizeInventoryItem(item));

    return NextResponse.json({
      items: attachWardrobeImageUrls(searchedItems.slice(0, PAGE_SIZE)),
      total: keyword ? searchedItems.length : (count ?? searchedItems.length),
      shown: Math.min(searchedItems.length, PAGE_SIZE),
      limit: PAGE_SIZE,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "读取衣柜列表失败",
      },
      { status: 500 },
    );
  }
}
