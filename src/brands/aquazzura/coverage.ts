import type {
  AquazzuraCatalogStatus,
  AquazzuraColorway,
  AquazzuraExclusion,
  AquazzuraExclusionReason,
  AquazzuraPublishDecision,
} from "./types";

const BLOCKING_REASONS = new Set<AquazzuraExclusionReason>([
  "ambiguous-product-type",
  "missing-identity",
  "missing-gallery",
  "missing-size",
  "missing-color",
]);

export interface AquazzuraAssessmentInput {
  blocked: boolean;
  sourceReportedTotal: number | null;
  sourceReportedTotalAtEnd: number | null;
  listedCount: number;
  accepted: readonly AquazzuraColorway[];
  excluded: readonly AquazzuraExclusion[];
  paginationExhausted: boolean;
  hitPageCap: boolean;
  errors: readonly string[];
}

export interface AquazzuraAssessment {
  status: AquazzuraCatalogStatus;
  blocker: string | null;
  newProducts: number;
  families: number;
  listedInNewArrivalsShoes: number;
  categoryCounts: Record<string, number>;
}

/**
 * FULL means the EU shoes category was paginated to the same total at the start
 * and end, every listing identity is an accepted women's shoe or a justified
 * exclusion, and accepted colorways keep their own gallery, size SKUs, and color.
 * A first baseline is not marked NEW as a group. One explicit product flag may be NEW.
 */
export function assessAquazzuraCatalog(input: AquazzuraAssessmentInput): AquazzuraAssessment {
  const newProducts = input.accepted.filter((product) => product.isNew || product.hasNewBadge).length;
  const listedInNewArrivalsShoes = input.accepted.filter((product) => product.listedInNewArrivalsShoes).length;
  const families = new Set(input.accepted.map((product) => product.modelCode)).size;
  const categoryCounts: Record<string, number> = {};
  for (const product of input.accepted) {
    categoryCounts[product.category] = (categoryCounts[product.category] ?? 0) + 1;
  }
  const base = { newProducts, families, listedInNewArrivalsShoes, categoryCounts };

  if (input.blocked) return { ...base, status: "BLOCKED", blocker: "OFFICIAL_STOREFRONT_BLOCKED" };
  if (input.errors.length > 0) return { ...base, status: "PARTIAL", blocker: input.errors[0] ?? "PAGE_ERRORS" };
  if (input.sourceReportedTotal === null) return { ...base, status: "PARTIAL", blocker: "SOURCE_TOTAL_UNKNOWN" };
  if (input.sourceReportedTotalAtEnd === null) {
    return { ...base, status: "PARTIAL", blocker: "SOURCE_TOTAL_UNCONFIRMED" };
  }
  if (input.sourceReportedTotalAtEnd !== input.sourceReportedTotal) {
    return { ...base, status: "PARTIAL", blocker: "SOURCE_TOTAL_CHANGED" };
  }
  if (!input.paginationExhausted || input.hitPageCap) {
    return { ...base, status: "PARTIAL", blocker: "PAGINATION_NOT_EXHAUSTED" };
  }
  if (input.listedCount !== input.sourceReportedTotal) {
    return { ...base, status: "PARTIAL", blocker: "SOURCE_TOTAL_NOT_RECONCILED" };
  }
  if (input.accepted.length + input.excluded.length !== input.listedCount) {
    return { ...base, status: "PARTIAL", blocker: "SCOPE_NOT_CLASSIFIED" };
  }
  if (input.excluded.some((item) => BLOCKING_REASONS.has(item.reason))) {
    return { ...base, status: "PARTIAL", blocker: "INCOMPLETE_OR_AMBIGUOUS_PRODUCT" };
  }
  if (input.accepted.some((product) => product.images.length === 0 || product.sizes.length === 0 || !product.color)) {
    return { ...base, status: "PARTIAL", blocker: "GALLERY_SIZE_OR_COLOR_INCOMPLETE" };
  }
  if (input.accepted.length > 0 && newProducts === input.accepted.length) {
    return { ...base, status: "PARTIAL", blocker: "BASELINE_COLLECTIVELY_NEW" };
  }
  if (input.accepted.length === 0) return { ...base, status: "FAILED", blocker: "EMPTY_SHOES_CATALOG" };
  return { ...base, status: "FULL", blocker: null };
}

export function decideAquazzuraPublish(input: {
  previousAccepted: number | null;
  status: AquazzuraCatalogStatus;
  acceptedFootwear: number;
}): AquazzuraPublishDecision {
  const hasPrevious = input.previousAccepted !== null && input.previousAccepted > 0;
  if (input.status !== "FULL" || input.acceptedFootwear === 0) {
    return {
      publish: false,
      retainPrevious: hasPrevious,
      blocker: input.status === "FULL" ? "EMPTY_OR_FAILED_COLLECT" : input.status,
    };
  }
  if (hasPrevious && input.previousAccepted !== null && input.acceptedFootwear < input.previousAccepted * 0.6) {
    return { publish: false, retainPrevious: true, blocker: "CATASTROPHIC_CATALOG_DROP" };
  }
  return { publish: true, retainPrevious: false, blocker: null };
}
