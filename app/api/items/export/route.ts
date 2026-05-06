import { utils, write } from "xlsx";

import { searchInventoryItems } from "@/lib/search";
import { supabaseAdmin } from "@/lib/supabase";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const keyword = searchParams.get("q")?.trim() ?? "";

  const { data, error } = await supabaseAdmin
    .from("inventory_items")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    return new Response(`导出失败: ${error.message}`, { status: 500 });
  }

  const items = searchInventoryItems(data ?? [], keyword);
  const rows = items.map((item) => ({
    物品名称: item.name ?? "",
    数量: item.quantity ?? "",
    单位: item.unit ?? "",
    房间: item.room ?? "",
    具体位置: item.location_detail ?? "",
    分类: item.category ?? "",
    备注: item.note ?? "",
    别名: Array.isArray(item.aliases) ? item.aliases.join(" / ") : "",
    原始输入: item.raw_input ?? "",
    创建时间: item.created_at ?? "",
    更新时间: item.updated_at ?? "",
  }));

  const worksheet = utils.json_to_sheet(rows);
  const workbook = utils.book_new();
  utils.book_append_sheet(workbook, worksheet, "库存");
  const buffer = write(workbook, { type: "buffer", bookType: "xlsx" });

  return new Response(buffer, {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${keyword ? "inventory-search-results" : "inventory-items"}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
