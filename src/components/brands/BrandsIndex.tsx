import { useLayoutEffect, useState, type RefObject } from "react";

import { BRAND_PRICE_SEGMENTS, type BrandPriceSegmentFilter } from "../../brands/brandPriceSegments";
import { ALL_COUNTRIES_ID } from "../../brands/countryGrouping";
import {
  brandDirectoryEntries,
  brandSummariesForIndex,
  countryOptionsFromSummary,
} from "../../catalog/brandIndexFromSummary";
import { loadCatalogSummary } from "../../catalog/catalogClient";
import { BrandDirectoryDate } from "../../catalog/CatalogFreshnessLine";
import { CatalogErrorState, CatalogLoadingState } from "../../catalog/CatalogStatus";
import type { CatalogBrandSummary } from "../../catalog/types";
import { useCatalogResource } from "../../catalog/useCatalogResource";
import { UI_COPY } from "../../presentation/turkishLabels";
import { useBrandFavorites } from "../../research/useBrandFavorites";
import BrandCountry from "./BrandCountry";
import BrandPreview, { Eye, useBrandPreview } from "./BrandPreview";

const defaults = {
  query: "",
  countryId: ALL_COUNTRIES_ID,
  segment: "all" as BrandPriceSegmentFilter,
  savedOnly: false,
};
export type DirectoryVisit = { filters: typeof defaults; scrollY: number };

interface BrandsIndexProps {
  onSelectBrand: (brandId: string, brandName: string) => void;
  lastVisit: RefObject<DirectoryVisit | null>;
}

function Heart({ filled }: { filled: boolean }) {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.55"
      fill={filled ? "currentColor" : "none"} aria-hidden="true">
      <path d="M20.8 4.9a5.5 5.5 0 0 0-7.8 0l-1 1-1-1a5.5 5.5 0 0 0-7.8 7.8L12 21.3l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z" />
    </svg>
  );
}

const fields = "grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_3rem] items-center gap-x-2 min-[440px]:grid-cols-[minmax(0,1fr)_5.125rem_2.75rem]";
const iconButton = "touch-target grid size-9 shrink-0 place-items-center text-ink-muted hover:bg-cream-dark hover:text-ink";
const inputStyle = "h-11 min-w-0 border border-line bg-white/40 px-3 text-sm focus:border-ink focus:outline-1 focus:outline-ink";

export default function BrandsIndex({ onSelectBrand, lastVisit }: BrandsIndexProps) {
  const { state, retry } = useCatalogResource(() => loadCatalogSummary(), []);
  const [filters, setFilters] = useState(() => lastVisit.current?.filters ?? defaults);
  const { countryId, segment, savedOnly, query } = filters;
  const { isSaved, setSaved } = useBrandFavorites();
  const preview = useBrandPreview();

  useLayoutEffect(() => {
    if (state.status === "ready" && lastVisit.current) {
      window.scrollTo({ top: lastVisit.current.scrollY, behavior: "instant" });
      lastVisit.current = null;
    }
  }, [state.status, lastVisit]);

  function openBrand(card: CatalogBrandSummary) {
    lastVisit.current = { filters, scrollY: window.scrollY };
    preview.close();
    onSelectBrand(card.brandId, card.brandName);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  if (state.status === "loading") return <CatalogLoadingState message={UI_COPY.appLoading} />;
  if (state.status === "error") return <CatalogErrorState onRetry={retry} />;

  const countries = countryOptionsFromSummary(state.data);
  const savedCount = state.data.brands.filter((card) => isSaved(card.brandId)).length;
  const cards = brandDirectoryEntries(
    brandSummariesForIndex(state.data, countryId, segment).filter((card) => !savedOnly || isSaved(card.brandId)),
    query,
  );
  const filtered = !!query || countryId !== ALL_COUNTRIES_ID || segment !== "all" || savedOnly;

  return (
    <section className="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-7" aria-label="Marka rehberi">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-2.5">
          <h2 className="font-serif text-2xl font-medium tracking-wide sm:text-3xl">{UI_COPY.brandsTitle}</h2>
          <span role="status" className="text-sm tabular-nums text-ink-muted">
            {cards.length}<span className="sr-only"> marka</span>
          </span>
        </div>
        <button type="button" aria-pressed={savedOnly}
          onClick={() => setFilters({ ...filters, savedOnly: !savedOnly })}
          className="touch-target flex items-center gap-2 border border-line px-3 py-2 text-xs hover:border-ink aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-cream">
          <Heart filled={savedOnly} />
          <span><span className="hidden sm:inline">Kaydettiğim markalar</span>
            <span className="sm:hidden">Kayıtlı</span> ({savedCount})</span>
        </button>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_12rem_12rem] sm:gap-3">
        <label className="relative col-span-2 sm:col-span-1">
          <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" fill="none"
            className="pointer-events-none absolute top-3 left-3 text-ink-muted" aria-hidden="true">
            <circle cx="10" cy="10" r="7" /><path d="m15.5 15.5 6 6" />
          </svg>
          <input type="search" aria-label="Marka ara" placeholder="Marka ara" autoComplete="off"
            value={query} onChange={(event) => setFilters({ ...filters, query: event.target.value })}
            className={inputStyle + " w-full pl-10 text-base sm:text-sm"} />
        </label>
        <select aria-label="Ülke" className={inputStyle} value={countryId}
          onChange={(event) => setFilters({ ...filters, countryId: event.target.value })}>
          <option value={ALL_COUNTRIES_ID}>Tüm ülkeler</option>
          {countries.map(({ id, label, count }) => <option key={id} value={id}>{label} ({count})</option>)}
        </select>
        <select aria-label="Marka sınıfı" className={inputStyle} value={segment}
          onChange={(event) => setFilters({ ...filters, segment: event.target.value as BrandPriceSegmentFilter })}>
          <option value="all">Tüm sınıflar</option>
          {BRAND_PRICE_SEGMENTS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </select>
      </div>

      <div className="my-3 flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
        <p className="flex items-center gap-2"><Eye />
          <span className="hidden sm:inline">Önizleme için marka adının üzerine gel veya göz simgesine tıkla.</span>
          <span className="sm:hidden">Önizleme için göz simgesine dokun.</span>
        </p>
        {filtered && <button type="button" className="shrink-0 py-1 underline underline-offset-4 hover:text-ink"
          onClick={() => setFilters(defaults)}>Filtreleri temizle</button>}
      </div>

      {cards.length ? (
        <>
          <div aria-hidden="true" className="grid gap-x-8 min-[800px]:grid-cols-2 min-[1200px]:grid-cols-3">
            {["flex", "hidden min-[800px]:flex", "hidden min-[1200px]:flex"].slice(0, cards.length).map((display) => (
              <div key={display} className={display + " items-center border-b border-ink/50 py-2 text-[10px] font-medium tracking-widest text-ink-muted"}>
                <div className={fields}>
                  <span>MARKA <span className="tracking-normal">A–Z</span></span>
                  <span className="hidden min-[440px]:block">ÜLKE</span>
                  <span className="text-right">MODEL</span>
                </div>
                <span className="touch-target w-9 !min-h-0" /><span className="touch-target w-9 !min-h-0" />
              </div>
            ))}
          </div>
          <ul className="gap-x-8 min-[800px]:columns-2 min-[1200px]:columns-3">
            {cards.map((card) => {
              const saved = isSaved(card.brandId);
              const available = !!(card.previewModels?.length || card.images.length);
              const visible = preview.active?.card.brandId === card.brandId;
              const saveLabel = saved ? "Kaydedilenlerden çıkar" : "Markayı kaydet";
              return (
                <li key={card.brandId} onPointerLeave={preview.leave}
                  className="flex break-inside-avoid items-center border-b border-line hover:bg-white/60 focus-within:bg-white/60">
                  <button type="button" onClick={() => openBrand(card)}
                    aria-describedby={visible && preview.active?.mode !== "dialog" ? "brand-preview" : undefined}
                    onPointerEnter={(event) => {
                      if (available && event.pointerType === "mouse") preview.show(card, event.currentTarget, "hover");
                    }}
                    onFocus={(event) => {
                      if (available && event.currentTarget.matches(":focus-visible")) preview.show(card, event.currentTarget, "focus");
                    }}
                    onBlur={preview.close}
                    className={fields + " min-h-14 py-1.5 text-left min-[440px]:py-0.5"}>
                    <span className="contents min-[440px]:block">
                      <span className="block text-[13px] leading-tight font-semibold tracking-[0.025em] [overflow-wrap:anywhere]">
                        {card.brandName}
                      </span>
                      <span className="col-start-1 row-start-3 mt-0.5 block text-[11px] leading-snug tracking-[-0.01em] text-ink-muted tabular-nums">
                        <BrandDirectoryDate freshness={card.brandFreshness} />
                      </span>
                    </span>
                    <BrandCountry card={card} />
                    <span className="col-start-2 row-span-3 row-start-1 text-right text-sm tabular-nums min-[440px]:col-start-3 min-[440px]:row-span-1">
                      {card.productCount}<span className="sr-only"> model</span>
                      {card.verifiedNewCount > 0 && (
                        <span className="block text-[10px] text-[#426752]">{UI_COPY.newCount(card.verifiedNewCount)}</span>
                      )}
                    </span>
                  </button>
                  <button type="button" aria-label={card.brandName + " modellerini önizle"} title="Modelleri önizle"
                    aria-haspopup="dialog" disabled={!available} className={iconButton + " disabled:opacity-30"}
                    onClick={(event) => preview.show(card, event.currentTarget, "dialog")}>
                    <Eye />
                  </button>
                  <button type="button" aria-label={card.brandName + " · " + saveLabel} title={saveLabel}
                    aria-pressed={saved} onClick={() => setSaved(card.brandId, !saved)}
                    className={iconButton + " aria-pressed:text-ink"}>
                    <Heart filled={saved} />
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="border-t border-line py-10 text-center text-sm text-ink-muted">
          {savedOnly && !savedCount ? UI_COPY.emptySavedBrands : "Bu filtrelere uygun marka bulunamadı."}
        </p>
      )}
      {preview.active && <BrandPreview preview={preview.active} onClose={preview.close}
        onEnter={preview.cancelTimer} onLeave={preview.leave}
        onOpen={() => openBrand(preview.active!.card)} />}
    </section>
  );
}
