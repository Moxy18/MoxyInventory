export const CATEGORY_OPTIONS = [
  "护肤品",
  "化妆品",
  "个护用品",
  "美发工具",
  "清洁用品",
  "配饰",
  "电子产品",
  "家电",
  "文具",
  "图书",
  "证件资料",
  "生活用品",
  "衣物",
  "家居用品",
  "餐具",
  "厨具",
  "运动用品",
] as const;

const CATEGORY_ALIAS_MAP: Record<string, (typeof CATEGORY_OPTIONS)[number]> = {
  护肤品: "护肤品",
  美妆护肤: "化妆品",
  化妆品: "化妆品",
  彩妆: "化妆品",
  美妆工具: "化妆品",
  个护用品: "个护用品",
  洗护用品: "个护用品",
  美发工具: "美发工具",
  清洁用品: "清洁用品",
  配饰: "配饰",
  电子产品: "电子产品",
  小家电: "家电",
  家电: "家电",
  文具: "文具",
  图书: "图书",
  证件: "证件资料",
  证件资料: "证件资料",
  生活用品: "生活用品",
  日常用品: "生活用品",
  衣物: "衣物",
  床品: "家居用品",
  家居用品: "家居用品",
  餐具: "餐具",
  厨具: "厨具",
  运动用品: "运动用品",
};

export function normalizeCategory(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  return CATEGORY_ALIAS_MAP[trimmed] ?? trimmed;
}

export function normalizeCategoryList(categories: string[] | null | undefined): string[] {
  const normalized = (categories ?? [])
    .map((value) => normalizeCategory(value))
    .filter((value): value is string => Boolean(value));

  return Array.from(new Set(normalized)).sort((a, b) => a.localeCompare(b, "zh-CN"));
}

export function splitCategoryValue(value: string | null | undefined) {
  if (!value) {
    return [];
  }

  return value
    .split("/")
    .map((item) => item.trim())
    .filter(Boolean);
}
