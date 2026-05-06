import { NextResponse } from "next/server";

import { normalizeCategoryList, splitCategoryValue } from "@/lib/categories";
import { supabaseAdmin } from "@/lib/supabase";

type MetadataType = "category" | "room" | "location";

type ManagedLocation = {
  room: string;
  name: string;
};

type ManagedMetadata = {
  writable: boolean;
  categories: string[];
  rooms: string[];
  locations: ManagedLocation[];
  diagnostics: string[];
};

type MetadataItem = {
  id: string;
  room: string | null;
  location_detail: string | null;
  categories: string[] | null;
  category: string | null;
};

function isMissingRelationError(message: string) {
  return message.includes("does not exist") || message.includes("Could not find the table");
}

function normalizeValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function isMissingTableError(message: string | undefined) {
  return Boolean(message && isMissingRelationError(message));
}

function getNormalizedCategories(item: Pick<MetadataItem, "categories" | "category">) {
  return normalizeCategoryList(
    Array.isArray(item.categories) && item.categories.length > 0
      ? item.categories
      : splitCategoryValue(item.category),
  );
}

async function fetchItemsForMetadata() {
  const [inventoryResult, wardrobeResult] = await Promise.all([
    supabaseAdmin
      .from("inventory_items")
      .select("id, room, location_detail, categories, category"),
    supabaseAdmin
      .from("wardrobe_items")
      .select("id, room, location_detail, categories, category"),
  ]);

  if (inventoryResult.error) {
    throw new Error(`读取库存元数据失败: ${inventoryResult.error.message}`);
  }

  if (wardrobeResult.error && !isMissingTableError(wardrobeResult.error.message)) {
    throw new Error(`读取衣柜元数据失败: ${wardrobeResult.error.message}`);
  }

  const items: MetadataItem[] = [
    ...(inventoryResult.data ?? []),
    ...((wardrobeResult.data ?? []) as MetadataItem[]),
  ];

  return items;
}

async function fetchManagedMetadata() {
  const [categoryResult, roomResult, locationResult] = await Promise.all([
    supabaseAdmin.from("inventory_categories").select("name").order("name"),
    supabaseAdmin.from("inventory_rooms").select("name").order("name"),
    supabaseAdmin
      .from("inventory_locations")
      .select("room_name, name")
      .order("room_name")
      .order("name"),
  ]);

  const diagnostics = [categoryResult.error, roomResult.error, locationResult.error]
    .filter(Boolean)
    .map((error) => error?.message ?? "未知数据库错误");

  return {
    writable: diagnostics.length === 0,
    categories: categoryResult.error ? [] : (categoryResult.data ?? []).map((item) => item.name),
    rooms: roomResult.error ? [] : (roomResult.data ?? []).map((item) => item.name),
    locations: locationResult.error
      ? []
      : (locationResult.data ?? []).map((item) => ({
          room: item.room_name,
          name: item.name,
        })),
    diagnostics,
  };
}

async function buildMetadata() {
  const [managed, items] = await Promise.all([fetchManagedMetadata(), fetchItemsForMetadata()]);

  const categories = new Set(managed.categories);
  const rooms = new Set(managed.rooms);
  const locationMap = new Map<string, Set<string>>();

  for (const location of managed.locations) {
    if (!locationMap.has(location.room)) {
      locationMap.set(location.room, new Set());
    }
    locationMap.get(location.room)?.add(location.name);
  }

  for (const item of items) {
    for (const category of getNormalizedCategories(item)) {
      categories.add(category);
    }

    const room = normalizeValue(item.room);
    const location = normalizeValue(item.location_detail);
    if (room) {
      rooms.add(room);
    }
    if (room && location) {
      if (!locationMap.has(room)) {
        locationMap.set(room, new Set());
      }
      locationMap.get(room)?.add(location);
    }
  }

  return {
    writable: managed.writable,
    categories: Array.from(categories).sort((a, b) => a.localeCompare(b, "zh-CN")),
    rooms: Array.from(rooms).sort((a, b) => a.localeCompare(b, "zh-CN")),
    locations: Array.from(locationMap.entries())
      .flatMap(([room, names]) =>
        Array.from(names)
          .sort((a, b) => a.localeCompare(b, "zh-CN"))
          .map((name) => ({ room, name })),
      ),
    diagnostics: managed.diagnostics,
  };
}

function buildManagedMetadataError(managed: ManagedMetadata, action: "新增" | "修改" | "删除") {
  const relationError = managed.diagnostics.find((message) => isMissingRelationError(message));
  if (relationError) {
    return `请先在 Supabase 执行当前 schema.sql，创建 inventory_categories、inventory_rooms、inventory_locations。原始错误：${relationError}`;
  }

  return `元数据${action}失败：${managed.diagnostics.join("；")}`;
}

async function fetchItemsForCategoryMutation() {
  const [inventoryResult, wardrobeResult] = await Promise.all([
    supabaseAdmin.from("inventory_items").select("id, categories, category"),
    supabaseAdmin.from("wardrobe_items").select("id, categories, category"),
  ]);

  if (inventoryResult.error) {
    throw new Error(`读取库存分类失败: ${inventoryResult.error.message}`);
  }

  if (wardrobeResult.error && !isMissingTableError(wardrobeResult.error.message)) {
    throw new Error(`读取衣柜分类失败: ${wardrobeResult.error.message}`);
  }

  return [
    { table: "inventory_items", rows: inventoryResult.data ?? [] },
    { table: "wardrobe_items", rows: (wardrobeResult.data ?? []) as MetadataItem[] },
  ] as const;
}

async function renameCategory(oldName: string, newName: string) {
  const { error: metadataError } = await supabaseAdmin
    .from("inventory_categories")
    .upsert({ name: newName }, { onConflict: "name" });

  if (metadataError) {
    throw new Error(`更新分类失败: ${metadataError.message}`);
  }

  const { error: deleteError } = await supabaseAdmin
    .from("inventory_categories")
    .delete()
    .eq("name", oldName);

  if (deleteError) {
    throw new Error(`清理旧分类失败: ${deleteError.message}`);
  }

  const targets = await fetchItemsForCategoryMutation();

  await Promise.all(
    targets.flatMap(({ table, rows }) =>
      rows
        .filter((item) => getNormalizedCategories(item).includes(oldName))
        .map(async (item) => {
          const nextCategories = normalizeCategoryList(
            getNormalizedCategories(item).map((value) => (value === oldName ? newName : value)),
          );

          const { error } = await supabaseAdmin
            .from(table)
            .update({
              categories: nextCategories,
              category: nextCategories.length > 0 ? nextCategories.join(" / ") : null,
            })
            .eq("id", item.id);

          if (error) {
            throw new Error(`批量更新分类失败: ${error.message}`);
          }
        }),
    ),
  );
}

async function deleteCategory(name: string) {
  const { error: metadataError } = await supabaseAdmin
    .from("inventory_categories")
    .delete()
    .eq("name", name);

  if (metadataError) {
    throw new Error(`删除分类失败: ${metadataError.message}`);
  }

  const targets = await fetchItemsForCategoryMutation();

  await Promise.all(
    targets.flatMap(({ table, rows }) =>
      rows
        .filter((item) => getNormalizedCategories(item).includes(name))
        .map(async (item) => {
          const nextCategories = normalizeCategoryList(
            getNormalizedCategories(item).filter((value) => value !== name),
          );

          const { error } = await supabaseAdmin
            .from(table)
            .update({
              categories: nextCategories,
              category: nextCategories.length > 0 ? nextCategories.join(" / ") : null,
            })
            .eq("id", item.id);

          if (error) {
            throw new Error(`删除分类失败: ${error.message}`);
          }
        }),
    ),
  );
}

async function renameRoom(oldName: string, newName: string) {
  const { error: upsertError } = await supabaseAdmin
    .from("inventory_rooms")
    .upsert({ name: newName }, { onConflict: "name" });

  if (upsertError) {
    throw new Error(`更新房间失败: ${upsertError.message}`);
  }

  const { error: deleteError } = await supabaseAdmin
    .from("inventory_rooms")
    .delete()
    .eq("name", oldName);

  if (deleteError) {
    throw new Error(`清理旧房间失败: ${deleteError.message}`);
  }

  const { error: locationsError } = await supabaseAdmin
    .from("inventory_locations")
    .update({ room_name: newName })
    .eq("room_name", oldName);

  if (locationsError) {
    throw new Error(`更新房间下的位置失败: ${locationsError.message}`);
  }

  const [inventoryItemsResult, wardrobeItemsResult] = await Promise.all([
    supabaseAdmin.from("inventory_items").update({ room: newName }).eq("room", oldName),
    supabaseAdmin.from("wardrobe_items").update({ room: newName }).eq("room", oldName),
  ]);

  if (inventoryItemsResult.error) {
    throw new Error(`更新库存房间失败: ${inventoryItemsResult.error.message}`);
  }

  if (wardrobeItemsResult.error && !isMissingTableError(wardrobeItemsResult.error.message)) {
    throw new Error(`更新衣柜房间失败: ${wardrobeItemsResult.error.message}`);
  }
}

async function deleteRoom(name: string) {
  const { error: roomError } = await supabaseAdmin
    .from("inventory_rooms")
    .delete()
    .eq("name", name);
  if (roomError) {
    throw new Error(`删除房间失败: ${roomError.message}`);
  }

  const { error: locationError } = await supabaseAdmin
    .from("inventory_locations")
    .delete()
    .eq("room_name", name);
  if (locationError) {
    throw new Error(`删除房间下的位置失败: ${locationError.message}`);
  }

  const [inventoryItemsResult, wardrobeItemsResult] = await Promise.all([
    supabaseAdmin
      .from("inventory_items")
      .update({ room: null, location_detail: null })
      .eq("room", name),
    supabaseAdmin
      .from("wardrobe_items")
      .update({ room: null, location_detail: null })
      .eq("room", name),
  ]);

  if (inventoryItemsResult.error) {
    throw new Error(`删除库存房间失败: ${inventoryItemsResult.error.message}`);
  }

  if (wardrobeItemsResult.error && !isMissingTableError(wardrobeItemsResult.error.message)) {
    throw new Error(`删除衣柜房间失败: ${wardrobeItemsResult.error.message}`);
  }
}

async function renameLocation(room: string, oldName: string, newName: string) {
  const { error: upsertError } = await supabaseAdmin
    .from("inventory_locations")
    .upsert({ room_name: room, name: newName }, { onConflict: "room_name,name" });

  if (upsertError) {
    throw new Error(`更新具体位置失败: ${upsertError.message}`);
  }

  const { error: deleteError } = await supabaseAdmin
    .from("inventory_locations")
    .delete()
    .eq("room_name", room)
    .eq("name", oldName);

  if (deleteError) {
    throw new Error(`清理旧具体位置失败: ${deleteError.message}`);
  }

  const [inventoryItemsResult, wardrobeItemsResult] = await Promise.all([
    supabaseAdmin
      .from("inventory_items")
      .update({ location_detail: newName })
      .eq("room", room)
      .eq("location_detail", oldName),
    supabaseAdmin
      .from("wardrobe_items")
      .update({ location_detail: newName })
      .eq("room", room)
      .eq("location_detail", oldName),
  ]);

  if (inventoryItemsResult.error) {
    throw new Error(`更新库存具体位置失败: ${inventoryItemsResult.error.message}`);
  }

  if (wardrobeItemsResult.error && !isMissingTableError(wardrobeItemsResult.error.message)) {
    throw new Error(`更新衣柜具体位置失败: ${wardrobeItemsResult.error.message}`);
  }
}

async function deleteLocation(room: string, name: string) {
  const { error: metadataError } = await supabaseAdmin
    .from("inventory_locations")
    .delete()
    .eq("room_name", room)
    .eq("name", name);

  if (metadataError) {
    throw new Error(`删除具体位置失败: ${metadataError.message}`);
  }

  const [inventoryItemsResult, wardrobeItemsResult] = await Promise.all([
    supabaseAdmin
      .from("inventory_items")
      .update({ location_detail: null })
      .eq("room", room)
      .eq("location_detail", name),
    supabaseAdmin
      .from("wardrobe_items")
      .update({ location_detail: null })
      .eq("room", room)
      .eq("location_detail", name),
  ]);

  if (inventoryItemsResult.error) {
    throw new Error(`删除库存具体位置失败: ${inventoryItemsResult.error.message}`);
  }

  if (wardrobeItemsResult.error && !isMissingTableError(wardrobeItemsResult.error.message)) {
    throw new Error(`删除衣柜具体位置失败: ${wardrobeItemsResult.error.message}`);
  }
}

export async function GET() {
  try {
    return NextResponse.json(await buildMetadata());
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "读取元数据失败" },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      type?: MetadataType;
      name?: string;
      room?: string;
    };
    const type = body.type;
    const name = normalizeValue(body.name);
    const room = normalizeValue(body.room);

    if (!type || !name) {
      return NextResponse.json({ error: "缺少必要参数" }, { status: 400 });
    }

    const managed = await fetchManagedMetadata();
    if (!managed.writable) {
      return NextResponse.json(
        { error: buildManagedMetadataError(managed, "新增") },
        { status: 500 },
      );
    }

    if (type === "category") {
      const { error } = await supabaseAdmin
        .from("inventory_categories")
        .upsert({ name }, { onConflict: "name" });
      if (error) throw new Error(`新增分类失败: ${error.message}`);
    }

    if (type === "room") {
      const { error } = await supabaseAdmin
        .from("inventory_rooms")
        .upsert({ name }, { onConflict: "name" });
      if (error) throw new Error(`新增房间失败: ${error.message}`);
    }

    if (type === "location") {
      if (!room) {
        return NextResponse.json({ error: "新增具体位置时必须指定房间" }, { status: 400 });
      }

      const { error } = await supabaseAdmin
        .from("inventory_locations")
        .upsert({ room_name: room, name }, { onConflict: "room_name,name" });
      if (error) throw new Error(`新增具体位置失败: ${error.message}`);
    }

    return NextResponse.json({ success: true, metadata: await buildMetadata() });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "保存元数据失败" },
      { status: 500 },
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const body = (await request.json()) as {
      type?: MetadataType;
      oldName?: string;
      newName?: string;
      room?: string;
    };
    const type = body.type;
    const oldName = normalizeValue(body.oldName);
    const newName = normalizeValue(body.newName);
    const room = normalizeValue(body.room);

    if (!type || !oldName || !newName) {
      return NextResponse.json({ error: "缺少必要参数" }, { status: 400 });
    }

    const managed = await fetchManagedMetadata();
    if (!managed.writable) {
      return NextResponse.json(
        { error: buildManagedMetadataError(managed, "修改") },
        { status: 500 },
      );
    }

    if (type === "category") {
      await renameCategory(oldName, newName);
    }

    if (type === "room") {
      await renameRoom(oldName, newName);
    }

    if (type === "location") {
      if (!room) {
        return NextResponse.json({ error: "重命名具体位置时必须指定房间" }, { status: 400 });
      }
      await renameLocation(room, oldName, newName);
    }

    return NextResponse.json({ success: true, metadata: await buildMetadata() });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "更新元数据失败" },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const body = (await request.json()) as {
      type?: MetadataType;
      name?: string;
      room?: string;
    };
    const type = body.type;
    const name = normalizeValue(body.name);
    const room = normalizeValue(body.room);

    if (!type || !name) {
      return NextResponse.json({ error: "缺少必要参数" }, { status: 400 });
    }

    const managed = await fetchManagedMetadata();
    if (!managed.writable) {
      return NextResponse.json(
        { error: buildManagedMetadataError(managed, "删除") },
        { status: 500 },
      );
    }

    if (type === "category") {
      await deleteCategory(name);
    }

    if (type === "room") {
      await deleteRoom(name);
    }

    if (type === "location") {
      if (!room) {
        return NextResponse.json({ error: "删除具体位置时必须指定房间" }, { status: 400 });
      }
      await deleteLocation(room, name);
    }

    return NextResponse.json({ success: true, metadata: await buildMetadata() });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "删除元数据失败" },
      { status: 500 },
    );
  }
}
