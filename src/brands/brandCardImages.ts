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

/** Rank the official galleries once. Keep the legacy cover and a small, diverse preview. */
export function selectBrandSummaryMedia(families: ModelFamily[]) {
  const ranked = rankedCovers(families);
  const images = ranked.slice(0, MAX_CARD_IMAGES).map(({ image }) => image);
  const previewModels: Array<{ name: string; image: string }> = [];
  const categories = new Set<string>();
  const familyIds = new Set<string>();
  const names = new Set<string>();
  const photos = new Set<string>();

  // Prefer different categories, then fill the gaps for specialist brands.
  for (const diversify of [true, false]) {
    for (const { family, image, score } of ranked) {
      if (previewModels.length === MAX_PREVIEW_MODELS) return { images, previewModels };
      const category = family.basicCategory ?? family.primaryCategory ?? family.category ?? "diger";
      if (diversify && (score < 0 || category === "diger" || categories.has(category))) continue;
      const name = family.canonicalName.trim();
      if (!name || familyIds.has(family.modelFamilyId)) continue;
      const style = stripColorwayDescriptors(name, family.variants[0]?.color) || name.toLowerCase();
      const photo = imageDedupeKey(image);
      if (names.has(style) || photos.has(photo)) continue;
      categories.add(category);
      familyIds.add(family.modelFamilyId);
      names.add(style);
      photos.add(photo);
      previewModels.push({ name, image });
    }
  }
  return { images, previewModels };
}

export function brandCardLayout(imageCount: number): "one" | "two" | "three" {
  // Phase 1: index cards always render a single hero. Keep the helper for callers.
  if (imageCount <= 0) return "one";
  return "one";
}
