import { normalizeCategoryList, splitCategoryValue } from "@/lib/categories";

type SearchableInventoryItem = {
  id: string;
  name: string | null;
  category: string | null;
  categories?: string[] | null;
  quantity?: number | null;
  unit?: string | null;
  room?: string | null;
  location_detail?: string | null;
  note?: string | null;
  aliases?: string[] | null;
  raw_input?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

function normalizeText(value: string) {
  return value.toLowerCase().replace(/[\s，,、；;\/]+/g, "");
}

function getCategories(item: SearchableInventoryItem) {
  return normalizeCategoryList(
    Array.isArray(item.categories) && item.categories.length > 0
      ? item.categories
      : splitCategoryValue(item.category),
  );
}

function buildSearchText(item: SearchableInventoryItem) {
  return normalizeText(
    [
      item.name,
      getCategories(item).join(" "),
      item.room,
      item.location_detail,
      item.note,
      item.unit,
      Array.isArray(item.aliases) ? item.aliases.join(" ") : "",
      item.raw_input,
    ]
      .filter(Boolean)
      .join(" "),
  );
}

function getSearchSegments(keyword: string) {
  return keyword
    .split(/[，,；;]+/)
    .map((segment) => segment.trim())
    .filter(Boolean);
}

function getSearchTokens(keyword: string) {
  return keyword
    .split(/[\s/，,、;；]+/)
    .map((token) => normalizeText(token))
    .filter(Boolean);
}

function isSubsequenceMatch(keyword: string, text: string) {
  let index = 0;

  for (const char of text) {
    if (char === keyword[index]) {
      index += 1;
      if (index === keyword.length) {
        return true;
      }
    }
  }

  return false;
}

function getSingleKeywordScore(text: string, keyword: string) {
  const normalizedKeyword = normalizeText(keyword);
  if (!normalizedKeyword) {
    return 1;
  }

  if (text.includes(normalizedKeyword)) {
    return 300 - Math.min(text.indexOf(normalizedKeyword), 50);
  }

  const tokens = getSearchTokens(keyword);
  if (tokens.length > 1 && tokens.every((token) => text.includes(token))) {
    return 220;
  }

  if (isSubsequenceMatch(normalizedKeyword, text)) {
    return 160;
  }

  const matchedChars = Array.from(new Set(normalizedKeyword.split(""))).filter((char) =>
    text.includes(char),
  ).length;

  if (normalizedKeyword.length >= 2 && matchedChars >= Math.max(2, normalizedKeyword.length - 1)) {
    return 100 + matchedChars;
  }

  return 0;
}

function getMatchScore(item: SearchableInventoryItem, keyword: string) {
  const text = buildSearchText(item);
  if (!text) {
    return 0;
  }

  const segments = getSearchSegments(keyword);
  if (segments.length > 1) {
    const segmentScores = segments.map((segment) => getSingleKeywordScore(text, segment));
    if (segmentScores.some((score) => score <= 0)) {
      return 0;
    }

    return segmentScores.reduce((total, score) => total + score, 0) + 80;
  }

  return getSingleKeywordScore(text, segments[0] ?? keyword);
}

export function normalizeInventoryItem<T extends SearchableInventoryItem>(item: T) {
  const categories = getCategories(item);

  return {
    ...item,
    categories,
    category: categories.length > 0 ? categories.join(" / ") : null,
  };
}

export function searchInventoryItems<T extends SearchableInventoryItem>(items: T[], keyword: string) {
  const normalizedKeyword = keyword.trim();
  const normalizedItems = items.map((item) => normalizeInventoryItem(item));

  if (!normalizedKeyword) {
    return normalizedItems;
  }

  return normalizedItems
    .map((item, index) => ({
      item,
      index,
      score: getMatchScore(item, normalizedKeyword),
    }))
    .filter((entry) => entry.score > 0)
    .sort((left, right) => {
      if (right.score !== left.score) {
        return right.score - left.score;
      }

      const leftTime = new Date(left.item.created_at ?? 0).getTime();
      const rightTime = new Date(right.item.created_at ?? 0).getTime();
      if (rightTime !== leftTime) {
        return rightTime - leftTime;
      }

      return left.index - right.index;
    })
    .map((entry) => entry.item);
}
