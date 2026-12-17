import type { LevelShoesListing } from "../collector/levelShoes";
import { LEVEL_SHOES_BASE } from "../collector/levelShoes";

export type LevelDesigner = { slug: string; name: string; count: number };
export type LevelDesignerScope = LevelDesigner & { path: string; expected: number };
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const shoes = /^shoes(?:\/[a-z0-9]+(?:-[a-z0-9]+)*){0,2}$/;
const positive = (n?: number): n is number => Number.isSafeInteger(n) && (n ?? 0) > 0;
export function labelKey(value?: string) {
  return value?.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase() ?? "";
}

// Only use designers offered on the UAE women's footwear page. Each product
// belongs to one designer; category counts, in contrast, may overlap.
export function levelDesigners(root: LevelShoesListing): LevelDesigner[] {
  if (root.urlPath !== "women/shoes.html" || root.analytics?.categoryPath !== "women/shoes" ||
      root.pagination?.page !== 0 || !positive(root.pagination.totalCount)) return [];
  const options = root.facets?.find(f => f.key === "brand")?.options;
  if (!Array.isArray(options) || !options.length || options.length > 500) return [];
  const result: LevelDesigner[] = [];
  const seen = new Set<string>();
  let count = 0;
  for (const item of options) {
    if (!item.value || !slug.test(item.value) || seen.has(item.value) || !item.name?.trim() ||
        !positive(item.count) || item.selected) return [];
    seen.add(item.value);
    count += item.count;
    result.push({ slug: item.value, name: item.name.trim(), count: item.count });
  }
  return count === root.pagination.totalCount ? result : [];
}

export function designerUrl(scope: LevelDesignerScope) {
  return LEVEL_SHOES_BASE + "/women/brands/" + scope.slug + "/" + scope.path;
}

export function validDesignerScope(scope: LevelDesignerScope, url: string, total: number) {
  return slug.test(scope.slug) && !!labelKey(scope.name) && shoes.test(scope.path) &&
    positive(scope.count) && positive(total) && total <= 100 && scope.expected === total &&
    (scope.path === "shoes" ? total === scope.count : total <= scope.count) && designerUrl(scope) === url;
}

export function assertDesignerListing(state: LevelShoesListing, scope: LevelDesignerScope) {
  const brandPath = "brands/" + scope.slug;
  const link = state.breadCrumbs?.at(-1)?.url;
  const page = state.pagination;
  if (state.urlPath !== brandPath + ".html" || state.analytics?.categoryPath !== brandPath ||
      !labelKey(scope.name) || labelKey(state.title) !== labelKey(scope.name) ||
      link !== designerUrl(scope) || !page || page.page !== 0 || page.totalCount !== scope.expected ||
      page.size !== Math.min(100, scope.expected) || state.products.length !== page.size) {
    throw new Error("designer, footwear filter or count does not match the parent listing");
  }
  if (state.products.some(item => labelKey(item.brandName) !== labelKey(scope.name) ||
      labelKey(item.analytics?.brand) !== labelKey(scope.name))) {
    throw new Error("unexpected designer in filtered shoes");
  }
}

// Split a large designer by the storefront's own shoe taxonomy. A leaf over
// the public window limit remains incomplete; never accept its first 100.
export function levelDesignerLeaves(state: LevelShoesListing, designer: LevelDesigner) {
  const leaves: LevelDesignerScope[] = [];
  const seen = new Set<string>();
  const categories = state.facets?.find(f => f.key === "category")?.options;
  function visit(items: typeof categories, parent: string, limit: number) {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      const path = item.value;
      if (!path || !shoes.test(path) || path.slice(0, path.lastIndexOf("/")) !== parent ||
          seen.has(path) || !positive(item.count) || item.count > limit ||
          item.navigationUrl !== LEVEL_SHOES_BASE + "/women/" + path) continue;
      seen.add(path);
      if (item.count > 100) visit(item.nested?.options, path, item.count);
      else leaves.push({ ...designer, path, expected: item.count });
    }
  }
  visit(categories, "shoes", designer.count);
  return leaves;
}
