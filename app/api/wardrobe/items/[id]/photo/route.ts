import { NextResponse } from "next/server";

import { supabaseAdmin } from "@/lib/supabase";
import {
  attachWardrobeImageUrl,
  getImageExtension,
  removeWardrobeImage,
  WARDROBE_BUCKET,
} from "@/lib/wardrobe-storage";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

const MAX_IMAGE_SIZE = 8 * 1024 * 1024;

export async function POST(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "请上传图片文件" }, { status: 400 });
    }

    if (!file.type.startsWith("image/")) {
      return NextResponse.json({ error: "只支持图片文件" }, { status: 400 });
    }

    if (file.size > MAX_IMAGE_SIZE) {
      return NextResponse.json({ error: "图片不能超过 8MB" }, { status: 400 });
    }

    const { data: existingItem, error: readError } = await supabaseAdmin
      .from("wardrobe_items")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (readError) {
      return NextResponse.json(
        { error: `读取衣物失败: ${readError.message}` },
        { status: 500 },
      );
    }

    if (!existingItem) {
      return NextResponse.json({ error: "没有找到要上传照片的衣物" }, { status: 404 });
    }

    const extension = getImageExtension(file.name, file.type);
    const path = `${id}/${Date.now()}-${crypto.randomUUID()}.${extension}`;
    const buffer = Buffer.from(await file.arrayBuffer());

    const { error: uploadError } = await supabaseAdmin.storage
      .from(WARDROBE_BUCKET)
      .upload(path, buffer, {
        contentType: file.type,
        upsert: false,
      });

    if (uploadError) {
      return NextResponse.json(
        { error: `上传图片失败: ${uploadError.message}` },
        { status: 500 },
      );
    }

    const { data: updatedItem, error: updateError } = await supabaseAdmin
      .from("wardrobe_items")
      .update({ image_path: path })
      .eq("id", id)
      .select("*")
      .maybeSingle();

    if (updateError || !updatedItem) {
      await removeWardrobeImage(path);
      return NextResponse.json(
        { error: updateError?.message ?? "更新图片信息失败" },
        { status: 500 },
      );
    }

    if (existingItem.image_path && existingItem.image_path !== path) {
      await removeWardrobeImage(existingItem.image_path);
    }

    return NextResponse.json({ item: attachWardrobeImageUrl(updatedItem) });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "上传图片失败",
      },
      { status: 500 },
    );
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const { data: existingItem, error: readError } = await supabaseAdmin
      .from("wardrobe_items")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (readError) {
      return NextResponse.json(
        { error: `读取衣物失败: ${readError.message}` },
        { status: 500 },
      );
    }

    if (!existingItem) {
      return NextResponse.json({ error: "没有找到要移除照片的衣物" }, { status: 404 });
    }

    if (existingItem.image_path) {
      await removeWardrobeImage(existingItem.image_path);
    }

    const { data: updatedItem, error: updateError } = await supabaseAdmin
      .from("wardrobe_items")
      .update({ image_path: null })
      .eq("id", id)
      .select("*")
      .maybeSingle();

    if (updateError || !updatedItem) {
      return NextResponse.json(
        { error: updateError?.message ?? "移除图片失败" },
        { status: 500 },
      );
    }

    return NextResponse.json({ item: attachWardrobeImageUrl(updatedItem) });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "移除图片失败",
      },
      { status: 500 },
    );
  }
}
