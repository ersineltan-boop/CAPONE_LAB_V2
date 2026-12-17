import { useMemo, useState } from "react";

import { loadMarketplaceShard } from "../../catalog/catalogClient";
import { CatalogFreshnessLine } from "../../catalog/CatalogFreshnessLine";
import { CatalogErrorState, CatalogLoadingState } from "../../catalog/CatalogStatus";
import type { CatalogSourceFreshness } from "../../catalog/types";
import { useCatalogResource } from "../../catalog/useCatalogResource";
import { getMarketplaceById } from "../../registry/data/marketplaces";
import { queryDiscoveredNewArrivals } from "../../newArrivals/discoveredQuery";
import type { NewArrivalsPeriod } from "../../newArrivals/query";
import {
  extractMarketplaceBrands,
  marketplaceBrowsePresentation,
  filterVerifiedNewForSource,
} from "../../source/sourceProductQuery";
import {
  countFamiliesByBasicCategory,
  filterFamiliesByBasicCategory,
} from "../../visual/basicCategories";
import { getPeriodLabel, UI_COPY } from "../../presentation/turkishLabels";
import { marketplaceCoverageText } from "../../presentation/marketplaceCoverage";
import SourceProductBrowse from "../source/SourceProductBrowse";

type MarketplaceMode = "all" | "catalog-added" | "verified-new" | "categories" | "brands";
const ADDITION_PERIODS: NewArrivalsPeriod[] = ["24H", "7D", "30D", "90D"];

interface MarketplaceDetailProps {
  marketplaceId: string;
  onBack: () => void;
  selectedCategoryId?: string | null;
  onSelectCategory?: (categoryId: string | null) => void;
}

export default function MarketplaceDetail({
  marketplaceId,
  onBack,
  selectedCategoryId: selectedCategoryFromNav = null,
  onSelectCategory,
}: MarketplaceDetailProps) {
  const marketplace = getMarketplaceById(marketplaceId);
  const [mode, setMode] = useState<MarketplaceMode>("all");
  const [additionPeriod, setAdditionPeriod] = useState<NewArrivalsPeriod>("7D");
  const [localCategoryId, setLocalCategoryId] = useState<string | null>(selectedCategoryFromNav);
  const [selectedBrand, setSelectedBrand] = useState<string | null>(null);
  const selectedCategoryId = onSelectCategory ? selectedCategoryFromNav : localCategoryId;
  const setSelectedCategoryId = onSelectCategory ?? setLocalCategoryId;
  const { state, retry } = useCatalogResource(
    () => loadMarketplaceShard(marketplaceId),
    [marketplaceId],
  );

  const shard = state.status === "ready" && state.data.id === marketplaceId ? state.data : undefined;
  const shardFamilies = shard?.families ?? [];
  const coverage = shard?.coverage;
  const lastVerifiedAt = coverage?.lastVerifiedAt;
  const freshness: CatalogSourceFreshness | undefined = shard?.marketplaceFreshness ??
    (lastVerifiedAt && Number.isFinite(Date.parse(lastVerifiedAt))
      ? { kind: "verified-update", at: lastVerifiedAt }
      : undefined);

  const marketplacePresentation = useMemo(
    () => marketplaceBrowsePresentation(shardFamilies, marketplaceId, selectedBrand),
    [shardFamilies, marketplaceId, selectedBrand],
  );
  const marketplaceFamilies = marketplacePresentation.families;

  const recentlyAddedFamilies = useMemo(() => {
    const byId = new Map(marketplaceFamilies.map((family) => [family.modelFamilyId, family]));
    return queryDiscoveredNewArrivals(marketplaceFamilies, {
      scope: { type: "SOURCE", sourceId: marketplaceId },
      period: additionPeriod,
    }).flatMap((item) => {
      const family = byId.get(item.modelFamilyId);
      return family ? [family] : [];
    });
  }, [marketplaceFamilies, marketplaceId, additionPeriod]);

  const categories = useMemo(
    () => countFamiliesByBasicCategory(shardFamilies).filter((item) => item.id !== "tumu"),
    [shardFamilies],
  );

  const brands = useMemo(
    () => extractMarketplaceBrands(shardFamilies, marketplaceId),
    [shardFamilies, marketplaceId],
  );

  const hasVerifiedNew = useMemo(
    () => filterVerifiedNewForSource(shardFamilies, marketplaceId, "90D").length > 0,
    [shardFamilies, marketplaceId],
  );

  if (!marketplace) {
    return <p className="py-8 text-center text-sm text-ink-muted">Pazaryeri bulunamadı.</p>;
  }

  return (
    <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="space-y-4 border border-line bg-white/20 p-4 sm:p-5">
        <div className="space-y-2">
          <button
            type="button"
            onClick={onBack}
            className="text-[10px] tracking-wide text-ink-muted hover:text-ink"
          >
            ← {UI_COPY.backToMarketplaces}
          </button>
          <h2 className="font-serif text-lg font-medium tracking-wide">{marketplace.name}</h2>
          {shard ? (
            <p className="text-[10px] text-ink-muted">
              {UI_COPY.modelsCount(marketplaceFamilies.length)} · {brands.length} marka ·{" "}
              {categories.length} kategori
            </p>
          ) : null}
        </div>

        {shard && (
          <CatalogFreshnessLine
            freshness={freshness}
            productCheckLabel="Pazaryerinde son ürün kontrolü"
          />
        )}
        {coverage?.status === "PARTIAL" ? (
          <p className="text-xs text-ink-muted">
            {marketplaceCoverageText(coverage)}
            {coverage.unmapped ? ` ${coverage.unmapped} ürün eşleştirilemedi.` : ""}
          </p>
        ) : null}
        {state.status === "loading" ? <CatalogLoadingState /> : null}
        {state.status === "error" ? <CatalogErrorState onRetry={retry} /> : null}

        {shard ? (
          <>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["all", UI_COPY.allProducts],
                  ["catalog-added", UI_COPY.marketplaceCatalogAdded],
                  ["verified-new", UI_COPY.categoryNewArrivals],
                  ["categories", UI_COPY.sourceCategories],
                  ["brands", UI_COPY.marketplaceBrands],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => {
                    setMode(value);
                    setSelectedCategoryId(null);
                    if (value !== "brands") setSelectedBrand(null);
                  }}
                  className={`border px-2.5 py-1.5 text-[10px] tracking-widest transition-colors ${
                    mode === value
                      ? "border-ink bg-ink text-cream"
                      : "border-line text-ink-muted hover:border-ink"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {mode === "verified-new" && !hasVerifiedNew && (
              <p className="text-[10px] text-ink-muted">{UI_COPY.noVerifiedNewAtSource}</p>
            )}

            {mode === "catalog-added" && (
              <div className="space-y-2">
                <p className="text-xs text-ink-muted">{UI_COPY.marketplaceCatalogAddedInfo}</p>
                <div className="flex flex-wrap gap-2" aria-label="Kataloğa eklenme dönemi">
                  {ADDITION_PERIODS.map((period) => (
                    <button
                      key={period}
                      type="button"
                      onClick={() => setAdditionPeriod(period)}
                      aria-pressed={additionPeriod === period}
                      className={`border px-2.5 py-1.5 text-[10px] tracking-widest transition-colors ${
                        additionPeriod === period
                          ? "border-ink bg-ink text-cream"
                          : "border-line text-ink-muted hover:border-ink"
                      }`}
                    >
                      {getPeriodLabel(period)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {mode === "brands" ? (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedBrand(null)}
                    className={`border px-2 py-1 text-[10px] ${
                      !selectedBrand ? "border-ink bg-ink text-cream" : "border-line text-ink-muted"
                    }`}
                  >
                    {UI_COPY.allProducts}
                  </button>
                  {brands.map((entry) => (
                    <button
                      key={entry.brand}
                      type="button"
                      onClick={() => setSelectedBrand(entry.brand)}
                      className={`border px-2 py-1 text-[10px] ${
                        selectedBrand === entry.brand
                          ? "border-ink bg-ink text-cream"
                          : "border-line text-ink-muted"
                      }`}
                    >
                      {entry.brand} ({entry.count})
                    </button>
                  ))}
                </div>
                <SourceProductBrowse
                  sourceId={marketplaceId}
                  sourceLabel={marketplace.name}
                  mode="all"
                  baseFamilies={marketplaceFamilies}
                  brandFilter={selectedBrand}
                  showCategorySidebar={false}
                  hideSourceCategoryLabel
                  showPrice={marketplacePresentation.showPrice}
                />
              </div>
            ) : (
              <div className="space-y-3">
                {mode === "categories" ? (
                  <div className="flex max-w-4xl flex-wrap gap-2">
                    {countFamiliesByBasicCategory(marketplaceFamilies).map((category) => {
                      const active =
                        category.id === "tumu"
                          ? !selectedCategoryId
                          : selectedCategoryId === category.id;
                      return (
                        <button
                          key={category.id}
                          type="button"
                          onClick={() =>
                            setSelectedCategoryId(category.id === "tumu" ? null : category.id)
                          }
                          className={`border px-2 py-1 text-[10px] ${
                            active
                              ? "border-ink bg-ink text-cream"
                              : "border-line text-ink-muted"
                          }`}
                        >
                          {category.label} {category.count}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
                <SourceProductBrowse
                  key={mode === "catalog-added" ? `catalog-added-${additionPeriod}` : mode}
                  sourceId={marketplaceId}
                  sourceLabel={marketplace.name}
                  mode={mode === "verified-new" ? "verified-new" : "all"}
                  baseFamilies={
                    mode === "catalog-added"
                      ? recentlyAddedFamilies
                      : mode === "categories"
                      ? filterFamiliesByBasicCategory(marketplaceFamilies, selectedCategoryId)
                      : marketplaceFamilies
                  }
                  emptyBaseMessage={mode === "catalog-added" ? UI_COPY.emptyMarketplaceCatalogAdded : undefined}
                  selectedCategoryId={null}
                  showCategorySidebar={false}
                  hideSourceCategoryLabel
                  showPrice={marketplacePresentation.showPrice}
                />
              </div>
            )}
          </>
        ) : null}
      </div>
    </section>
  );
}
