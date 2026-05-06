import { NextResponse } from "next/server";

import { supabaseAdmin } from "@/lib/supabase";

export async function POST() {
  try {
    const { data: latest, error: latestError } = await supabaseAdmin
      .from("inventory_items")
      .select("id,input_batch_id,raw_input,created_at")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latestError) {
      return NextResponse.json(
        { error: `读取最近输入失败: ${latestError.message}` },
        { status: 500 },
      );
    }

    if (!latest) {
      return NextResponse.json({ error: "当前没有可以撤销的记录" }, { status: 404 });
    }

    if (latest.input_batch_id) {
      const { data: deletedRows, error: deleteError } = await supabaseAdmin
        .from("inventory_items")
        .delete()
        .eq("input_batch_id", latest.input_batch_id)
        .select("id");

      if (deleteError) {
        return NextResponse.json(
          { error: `撤销本次输入失败: ${deleteError.message}` },
          { status: 500 },
        );
      }

      return NextResponse.json({
        success: true,
        deletedCount: deletedRows?.length ?? 0,
        rawInput: latest.raw_input ?? "",
      });
    }

    const { data: deletedRows, error: fallbackDeleteError } = await supabaseAdmin
      .from("inventory_items")
      .delete()
      .eq("created_at", latest.created_at)
      .eq("raw_input", latest.raw_input ?? "")
      .select("id");

    if (fallbackDeleteError) {
      return NextResponse.json(
        { error: `撤销本次输入失败: ${fallbackDeleteError.message}` },
        { status: 500 },
      );
    }

    return NextResponse.json({
      success: true,
      deletedCount: deletedRows?.length ?? 0,
      rawInput: latest.raw_input ?? "",
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "撤销本次输入失败",
      },
      { status: 500 },
    );
  }
}
