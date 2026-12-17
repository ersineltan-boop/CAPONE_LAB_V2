import { slugifyCategoryId } from "../source/sourceCategories";
import type { LevelShoesListing } from "../collector/levelShoes";
import { LEVEL_SHOES_BASE, parseNextDataJson } from "../collector/levelShoes";

export type LevelDesigner = { slug: string; name: string; count: number };
export type LevelDesignerScope = LevelDesigner & { path: string; expected: number };
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const shoes = /^shoes(?:\/[a-z0-9]+(?:-[a-z0-9]+)*){0,2}$/;
const positive = (n?: number): n is number => Number.isSafeInteger(n) && (n ?? 0) > 0;
export function labelKey(value?: string) {
  return value?.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase() ?? "";
}

export const designerDirectoryUrl = LEVEL_SHOES_BASE + "/women/brands";
const titleKey = (value?: string) => labelKey(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "");

// Designer filters use names such as aquazzura, while the public women's
// index may link to a different canonical route (aquazzura-firenze).
export function resolveLevelDesignerRoutes(html: string, designers: LevelDesigner[]): LevelDesigner[] {
  type Entry = { name?: string; action?: { type?: string; url?: string; urlPath?: string; genderType?: string } };
  const props = parseNextDataJson(html)?.props as {
    pageProps?: {countryCode?: string; languageCode?: string; brandsList?: Entry[]}
  } | undefined;
  const page = props?.pageProps;
  if (page?.countryCode !== "ae" || page.languageCode !== "en" || !Array.isArray(page.brandsList)) return designers;
  const routes = new Map<string,string>();
  for (const entry of page.brandsList) {
    const action = entry?.action;
    if (!action || action.type !== "plp" || action.genderType !== "women" ||
        !action.urlPath || action.url !== LEVEL_SHOES_BASE + "/" + action.urlPath ||
        typeof entry.name !== "string" || !entry.name.trim()) continue;
    const route = /^women\/brands\/([a-z0-9-]+)\.html$/.exec(action.urlPath)?.[1];
    if (!route || !slug.test(route)) continue;
    const key = labelKey(entry.name);
    routes.set(key, routes.has(key) ? "" : route);
  }
  const chosen = designers.map(d => ({...d, slug: routes.get(labelKey(d.name)) || d.slug}));
  // An alias cannot be shared between different designers.
  return new Set(chosen.map(d => d.slug)).size === designers.length ? chosen : designers;
}

// Only use designers offered on the UAE women's footwear page. Each product
// belongs to one designer; category counts, in contrast, may overlap.
export function levelDesigners(root: LevelShoesListing): LevelDesigner[] {
  if (root.urlPath !== "women/shoes.html" || root.analytics?.categoryPath !== "women/shoes" ||
      root.pagination?.page !== 0 || !positive(root.pagination.totalCount)) return [];
  const groups = Array.isArray(root.facets) ? root.facets.filter(f => f.key === "brand") : [];
  const options = groups.length === 1 ? groups[0]?.options : undefined;
  if (!Array.isArray(options) || !options.length || options.length > 500) return [];
  const result: LevelDesigner[] = [];
  const seen = new Set<string>();
  let count = 0;
  for (const item of options) {
    if (typeof item.value !== "string" || !slug.test(item.value) || seen.has(item.value) || typeof item.name !== "string" || !item.name.trim() ||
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

export function designerCategoryId(scope: LevelDesignerScope, name?: string | null) {
  const id = ["designer", scope.slug, scope.path.replaceAll("/", "-")];
  if (scope.path === "shoes" && name) id.push(slugifyCategoryId(name));
  return id.join("-");
}

export function validDesignerScope(scope: LevelDesignerScope, url: string, total: number) {
  return typeof scope.slug === "string" && slug.test(scope.slug) && typeof scope.name === "string" &&
    !!labelKey(scope.name) && typeof scope.path === "string" && shoes.test(scope.path) &&
    positive(scope.count) && positive(total) && total <= 100 && scope.expected === total &&
    (scope.path === "shoes" ? total === scope.count : total <= scope.count) && designerUrl(scope) === url;
}

export function assertDesignerListing(state: LevelShoesListing, scope: LevelDesignerScope, navigationOnly = false) {
  const brandPath = "brands/" + scope.slug;
  const link = state.breadCrumbs?.at(-1)?.url;
  const page = state.pagination;
  if (state.urlPath !== brandPath + ".html" || state.analytics?.categoryPath !== brandPath ||
      !labelKey(scope.name) || titleKey(state.title) !== titleKey(scope.name) ||
      link !== designerUrl(scope) || !page || page.page !== 0 || page.totalCount !== scope.expected ||
      !positive(page.size) || page.size > Math.min(100, scope.expected) || state.products.length !== page.size) {
    throw new Error("designer, footwear filter or count does not match the parent listing");
  }
  // Navigation only reads the advertised child counts. Every child still
  // needs its own complete replay. No incomplete parent's cards are returned.
  if (navigationOnly) return;
  if (page.size !== scope.expected) throw new Error("incomplete designer window");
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
