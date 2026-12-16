import type { ModelFamily } from "../modelFamily/types";
import { pickBestCoverImage, scoreCoverImageUrl } from "../images/coverImageScore";
import { imageDedupeKey, normalizeProductImageUrls } from "../images/resolveImageQuality";
import { collectModelFamilyImages } from "../modelFamily/familyImages";
import { stripColorwayDescriptors } from "../modelFamily/safeNameColorway";

const MAX_CARD_IMAGES = 1;
const MAX_PREVIEW_MODELS = 4;

function familyCoverCandidate(family: ModelFamily): string | null {
  const images = normalizeProductImageUrls(collectModelFamilyImages(family));
  return pickBestCoverImage(images);
}

function rankedCovers(families: ModelFamily[]) {
  return families.flatMap((family) => {
    const image = familyCoverCandidate(family);
    return image ? [{ family, image, score: scoreCoverImageUrl(image) }] : [];
  }).sort((a, b) => b.score - a.score);
}

export function selectBrandCardImages(
  families: ModelFamily[],
  maxImages = MAX_CARD_IMAGES,
): string[] {
  const selected: string[] = [];
  const seen = new Set<string>();

  for (const { image } of rankedCovers(families)) {
    const key = imageDedupeKey(image);
    if (seen.has(key)) continue;
    seen.add(key);
    selected.push(image);
    if (selected.length >= maxImages) break;
  }

  return selected;
}

/** Rank a single source's galleries once. Keep the legacy cover and a small, diverse preview. */
function selectSummaryMedia(families: ModelFamily[], distinctBy: "style" | "brand") {
  const ranked = rankedCovers(families);
  const images = ranked.slice(0, MAX_CARD_IMAGES).map(({ image }) => image);
  const previewModels: Array<{ name: string; brand: string; image: string }> = [];
  const categories = new Set<string>();
  const familyIds = new Set<string>();
  const identities = new Set<string>();
  const photos = new Set<string>();

  // Prefer different categories, then fill the gaps for specialist brands.
  for (const diversify of [true, false]) {
    for (const { family, image, score } of ranked) {
      if (previewModels.length === MAX_PREVIEW_MODELS) return { images, previewModels };
      const category = family.basicCategory ?? family.primaryCategory ?? family.category ?? "diger";
      if (diversify && (score < 0 || category === "diger" || categories.has(category))) continue;
      if (familyIds.has(family.modelFamilyId)) continue;
      const brand = family.brand.trim();
      const photo = imageDedupeKey(image);
      if (photos.has(photo)) continue;
      // A marketplace's normalized grouping name may omit parts of a product title.
      const variant = distinctBy === "brand"
        ? family.variants.find((item) => item.images.some((url) => imageDedupeKey(url) === photo))
        : undefined;
      const name = variant?.title?.trim() || family.canonicalName.trim();
      if (!name) continue;
      const identity = distinctBy === "brand"
        ? brand.toLowerCase().normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "")
        : stripColorwayDescriptors(name, family.variants[0]?.color) || name.toLowerCase();
      if (!identity || identities.has(identity)) continue;
      categories.add(category);
      familyIds.add(family.modelFamilyId);
      identities.add(identity);
      photos.add(photo);
      previewModels.push({ name, brand, image });
    }
  }
  return { images, previewModels };
}

export function selectBrandSummaryMedia(families: ModelFamily[]) {
  const { images, previewModels } = selectSummaryMedia(families, "style");
  return { images, previewModels: previewModels.map(({ name, image }) => ({ name, image })) };
}

export function selectMarketplaceSummaryMedia(families: ModelFamily[]) {
  return selectSummaryMedia(families, "brand");
}

export function brandCardLayout(imageCount: number): "one" | "two" | "three" {
  // Phase 1: index cards always render a single hero. Keep the helper for callers.
  if (imageCount <= 0) return "one";
  return "one";
}
