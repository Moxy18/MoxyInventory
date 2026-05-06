import { NextResponse } from "next/server";

import { normalizeCategoryList } from "@/lib/categories";
import { inventoryUpdateSchema } from "@/lib/schema";
import { supabaseAdmin } from "@/lib/supabase";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const body = (await request.json()) as Record<string, unknown>;
    const categories = normalizeCategoryList(
      Array.isArray(body.categories)
        ? body.categories.filter((value): value is string => typeof value === "string")
        : [],
    );
    const parsed = inventoryUpdateSchema.safeParse({
      name: body.name,
      quantity: body.quantity,
      room: body.room ?? null,
      location_detail: body.location_detail ?? null,
      note: body.note ?? null,
      categories,
    });

    if (!parsed.success) {
      return NextResponse.json({ error: "更新数据格式不正确" }, { status: 400 });
    }

    const { data, error } = await supabaseAdmin
      .from("inventory_items")
      .update({
        name: parsed.data.name,
        quantity: parsed.data.quantity,
        room: parsed.data.room,
        location_detail: parsed.data.location_detail,
        note: parsed.data.note,
        categories: parsed.data.categories,
        category:
          parsed.data.categories.length > 0 ? parsed.data.categories.join(" / ") : null,
      })
      .eq("id", id)
      .select("*")
      .maybeSingle();

    if (error) {
      return NextResponse.json(
        { error: `更新物品失败: ${error.message}` },
        { status: 500 },
      );
    }

    if (!data) {
      return NextResponse.json({ error: "没有找到要更新的物品" }, { status: 404 });
    }

    return NextResponse.json({ item: data });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "更新物品失败",
      },
      { status: 500 },
    );
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const { error } = await supabaseAdmin.from("inventory_items").delete().eq("id", id);

    if (error) {
      return NextResponse.json(
        { error: `删除物品失败: ${error.message}` },
        { status: 500 },
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "删除物品失败",
      },
      { status: 500 },
    );
  }
}
