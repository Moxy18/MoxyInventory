import { z } from "zod";

export const inventoryItemSchema = z.object({
  name: z.string().min(1),
  category: z.string().nullable().optional(),
  categories: z.array(z.string()).nullable().optional(),
  quantity: z.number().int().positive(),
  unit: z.string().nullable(),
  room: z.string().nullable(),
  location_detail: z.string().nullable(),
  note: z.string().nullable(),
  aliases: z.array(z.string()).nullable(),
});

export const inventorySaveSchema = z.object({
  intent: z.literal("add_items"),
  room: z.string().nullable(),
  location_detail: z.string().nullable(),
  note: z.string().nullable(),
  items: z.array(inventoryItemSchema).min(1),
});

export const querySchema = z.object({
  intent: z.literal("find_item"),
  item_name: z.string().nullable(),
  room: z.string().nullable(),
});

export const inventoryUpdateSchema = z.object({
  name: z.string().min(1),
  quantity: z.number().int().positive(),
  room: z.string().nullable(),
  location_detail: z.string().nullable(),
  note: z.string().nullable(),
  categories: z.array(z.string()).max(10),
});

export type InventorySave = z.infer<typeof inventorySaveSchema>;
export type QueryIntent = z.infer<typeof querySchema>;
export type InventoryUpdate = z.infer<typeof inventoryUpdateSchema>;
