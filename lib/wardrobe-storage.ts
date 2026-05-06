import { supabaseAdmin } from "@/lib/supabase";

export const WARDROBE_BUCKET = "wardrobe-images";

type WardrobeImageRecord = {
  image_path?: string | null;
};

function getPublicUrl(path: string | null | undefined) {
  if (!path) {
    return null;
  }

  const { data } = supabaseAdmin.storage.from(WARDROBE_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

export function attachWardrobeImageUrl<T extends WardrobeImageRecord>(item: T) {
  return {
    ...item,
    image_url: getPublicUrl(item.image_path),
  };
}

export function attachWardrobeImageUrls<T extends WardrobeImageRecord>(items: T[]) {
  return items.map((item) => attachWardrobeImageUrl(item));
}

export async function removeWardrobeImage(path: string | null | undefined) {
  if (!path) {
    return;
  }

  const { error } = await supabaseAdmin.storage.from(WARDROBE_BUCKET).remove([path]);
  if (error) {
    throw new Error(`删除衣柜图片失败: ${error.message}`);
  }
}

export function getImageExtension(fileName: string, mimeType: string) {
  const fromName = fileName.split(".").pop()?.trim().toLowerCase();
  if (fromName) {
    return fromName === "jpeg" ? "jpg" : fromName;
  }

  if (mimeType === "image/png") {
    return "png";
  }
  if (mimeType === "image/webp") {
    return "webp";
  }
  if (mimeType === "image/heic") {
    return "heic";
  }
  if (mimeType === "image/heif") {
    return "heif";
  }

  return "jpg";
}
