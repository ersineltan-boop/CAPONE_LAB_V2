import { useLayoutEffect, useState, type RefObject } from "react";

import { loadCatalogSummary } from "../../catalog/catalogClient";
import { CatalogErrorState, CatalogLoadingState } from "../../catalog/CatalogStatus";
import type { CatalogMarketplaceSummary } from "../../catalog/types";
import { useCatalogResource } from "../../catalog/useCatalogResource";
import { marketplaceCountry, marketplaceDirectory } from "../../presentation/marketplaceDirectory";
import { formatDateTurkish } from "../../presentation/turkishDates";
import { UI_COPY } from "../../presentation/turkishLabels";
import { CountryLabel } from "../brands/BrandCountry";
import BrandPreview, { Eye, useBrandPreview } from "../brands/BrandPreview";

const refreshLabels = {
  updated: "Güncellendi",
  access: "Kaynağa erişilemedi",
  verification: "Doğrulama tamamlanamadı",
  error: "Güncelleme tamamlanamadı",
};

export type MarketplaceVisit = { query: string; country: string; scrollY: number };

interface MarketplacesIndexProps {
  onSelectMarketplace: (marketplaceId: string) => void;
  lastVisit: RefObject<MarketplaceVisit | null>;
}

const fields = "grid flex-1 min-w-0 items-center gap-x-2 grid-cols-[minmax(0,1fr)_3rem_3.75rem] sm:grid-cols-[minmax(0,1fr)_4rem_5rem_10rem] md:grid-cols-[1.25fr_1fr_4rem_5rem_10rem] lg:grid-cols-[1.4fr_1.2fr_0.6fr_0.6fr_0.6fr_1.2fr] sm:gap-x-5";
const fieldStyle = "h-11 min-w-0 border border-line bg-white/40 px-3 text-sm focus:border-ink focus:outline-1 focus:outline-ink";
const count = new Intl.NumberFormat("tr-TR");

function UpdateDate({ entry }: { entry: CatalogMarketplaceSummary }) {
  const date = entry.marketplaceFreshness;
  const check = date?.kind === "official-product-check";
  const partial = !check && entry.marketplaceCoverage?.status === "PARTIAL";
  return (
    <span className="col-span-3 mt-1 text-[11px] leading-snug text-ink-muted sm:col-span-1 sm:mt-0 sm:text-right sm:text-xs">
      {date ? (
        <>
          <span className={check || partial ? "sm:block sm:text-[10px]" : "sm:sr-only"}>
            {check ? "Son ürün kontrolü" : partial ? "Kısmi güncelleme" : "Son güncelleme"}{" "}
          </span>
          <time dateTime={date.at}>{formatDateTurkish(date.at, "Europe/Istanbul")}</time>
        </>
      ) : "Güncelleme tarihi yok"}
      {entry.refreshAttempt?.outcome === "access" && (
        <span className="block text-[11px] leading-snug text-amber-800">
          {entry.sourceId === "free-people" ? "Ürün verisi için izin gerekiyor" : "Kaynağa erişilemedi"}
        </span>
      )}
    </span>
  );
}

export default function MarketplacesIndex({ onSelectMarketplace, lastVisit }: MarketplacesIndexProps) {
  const { state, retry } = useCatalogResource(() => loadCatalogSummary(), []);
  const [query, setQuery] = useState(() => lastVisit.current?.query ?? "");
  const [country, setCountry] = useState(() => lastVisit.current?.country ?? "");
  const preview = useBrandPreview<CatalogMarketplaceSummary>();

  useLayoutEffect(() => {
    if (state.status === "ready" && lastVisit.current) {
      window.scrollTo({ top: lastVisit.current.scrollY, behavior: "instant" });
      lastVisit.current = null;
    }
  }, [state.status, lastVisit]);

  function openMarketplace(id: string) {
    lastVisit.current = { query, country, scrollY: window.scrollY };
    preview.close();
    onSelectMarketplace(id);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  if (state.status === "loading") return <CatalogLoadingState message={UI_COPY.appLoading} />;
  if (state.status === "error") return <CatalogErrorState onRetry={retry} />;

  const visible = marketplaceDirectory(state.data.marketplaces);
  const entries = marketplaceDirectory(visible, query, country);
  const countries = new Map<string, string>();
  for (const entry of visible) {
    const { code, label } = marketplaceCountry(entry);
    if (code) countries.set(code, label);
  }

  return (
    <section aria-label="Pazaryeri rehberi" className="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-7">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="flex items-baseline gap-2.5">
          <h2 className="font-serif text-2xl font-medium tracking-wide sm:text-3xl">{UI_COPY.marketplacesTitle}</h2>
          <span role="status" className="text-sm tabular-nums text-ink-muted">
            {entries.length}<span className="sr-only"> pazaryeri</span>
          </span>
        </div>
        <div className="grid grid-cols-1 min-[460px]:grid-cols-[minmax(0,1fr)_13rem] gap-2 sm:grid-cols-[minmax(0,1fr)_14rem] md:w-1/2 md:min-w-[29rem]">
          <label className="relative min-w-0">
            <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.7" fill="none"
              className="pointer-events-none absolute top-3 left-3 text-ink-muted" aria-hidden="true">
              <circle cx="10" cy="10" r="7" /><path d="m15.5 15.5 6 6" />
            </svg>
            <input type="search" aria-label="Pazaryeri ara" placeholder="Pazaryeri ara" autoComplete="off"
              value={query} onChange={(event) => setQuery(event.target.value)}
              className={fieldStyle + " w-full pl-10 text-base sm:text-sm"} />
          </label>
          <select className={fieldStyle} aria-label="Ülke" value={country}
            onChange={(event) => setCountry(event.target.value)}>
            <option value="">Tüm ülkeler</option>
            {[...countries].sort((a, b) => a[1].localeCompare(b[1], "tr")).map(([code, label]) => (
              <option key={code} value={code}>{label}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="my-3 flex min-h-6 items-center justify-between gap-2 text-xs text-ink-muted">
        <p className="flex items-center gap-2"><Eye />
          <span className="hidden sm:inline">Önizleme için pazaryeri adının üzerine gel veya göz simgesine tıkla.</span>
          <span className="sm:hidden">Önizleme için göz simgesine dokun.</span>
        </p>
        {(query || country) && <button type="button" className="shrink-0 py-1 underline underline-offset-4 hover:text-ink"
          onClick={() => { setCountry(""); setQuery(""); }}>Filtreleri temizle</button>}
      </div>

      {entries.length ? (
        <>
          <div aria-hidden="true" className="flex items-center border-b border-ink/50 py-2 text-[10px] font-medium tracking-widest text-ink-muted">
            <div className={fields}>
              <span>PAZARYERİ <span className="tracking-normal">A–Z</span></span>
              <span className="hidden md:block">ÜLKE</span>
              <span className="text-right">MARKA</span>
              <span className="text-right">MODEL</span>
              <span className="hidden text-right lg:block">KATEGORİ</span>
              <span className="hidden text-right sm:block">SON GÜNCELLEME</span>
            </div>
            <span className="w-11 sm:ml-4" />
          </div>
          <ul>
            {entries.map((entry) => {
              const selected = preview.active?.card.sourceId === entry.sourceId;
              const available = !!(entry.previewModels?.length || entry.images.length);
              const origin = marketplaceCountry(entry);
              return (
                <li key={entry.sourceId} className="flex items-center border-b border-line hover:bg-white/60 focus-within:bg-white/60"
                  onPointerLeave={preview.leave}>
                  <button type="button" onClick={() => openMarketplace(entry.sourceId)}
                    className={fields + " min-h-14 py-2.5 text-left text-sm tabular-nums"}
                    aria-describedby={selected && preview.active?.mode !== "dialog" ? "brand-preview" : undefined}
                    onFocus={(event) => {
                      const name = event.currentTarget.firstElementChild;
                      if (available && name instanceof HTMLElement && event.currentTarget.matches(":focus-visible")) {
                        preview.show(entry, name, "focus");
                      }
                    }}
                    onBlur={preview.close}>
                    <span className="min-w-0" onPointerEnter={(event) => {
                      if (available && event.pointerType === "mouse") preview.show(entry, event.currentTarget, "hover");
                    }}>
                      <span lang="en" className="block text-[13px] leading-snug font-semibold tracking-[0.025em] uppercase">
                        {entry.name}
                      </span>
                      <span className="mt-0.5 block md:hidden"><CountryLabel {...origin} /></span>
                    </span>
                    <span className="hidden md:block"><CountryLabel {...origin} /></span>
                    <span className="text-right">{count.format(entry.brandCount)}<span className="sr-only"> marka</span></span>
                    <span className="text-right">{count.format(entry.productCount)}<span className="sr-only"> model</span>
                      {entry.verifiedNewCount > 0 && (
                        <span className="block text-[10px] text-[#426752]">{count.format(entry.verifiedNewCount)} yeni</span>
                      )}
                    </span>
                    <span className="hidden text-right lg:block">{entry.categoryCount}<span className="sr-only"> kategori</span></span>
                    <UpdateDate entry={entry} />
                  </button>
                  <button type="button" aria-haspopup="dialog" title="Modelleri önizle"
                    aria-label={entry.name + " modellerini önizle"} disabled={!available}
                    onClick={(event) => preview.show(entry, event.currentTarget, "dialog")}
                    className="grid size-11 shrink-0 place-items-center text-ink-muted hover:bg-cream-dark hover:text-ink disabled:opacity-30 sm:ml-4">
                    <Eye />
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="border-t border-line py-10 text-center text-sm text-ink-muted">
          {visible.length ? "Bu filtrelere uygun pazaryeri bulunamadı." : UI_COPY.marketplaceEmpty}
        </p>
      )}

      {preview.active && <BrandPreview preview={preview.active} onClose={preview.close}
        onEnter={preview.cancelTimer} onLeave={preview.leave}
        onOpen={() => openMarketplace(preview.active!.card.sourceId)} />}

      {visible.length > 0 && (
        <details className="mt-5 border border-line bg-white/40 p-4">
          <summary className="cursor-pointer text-sm font-medium">Pazaryeri güncelleme durumu</summary>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left text-xs">
              <thead className="border-b border-line text-ink-muted">
                <tr>
                  <th scope="col" className="py-2 pr-4 font-medium">Pazaryeri</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Son doğrulanmış güncelleme</th>
                  <th scope="col" className="py-2 pr-4 font-medium">Eklenen ürün</th>
                  <th scope="col" className="py-2 font-medium">Son otomatik kontrol</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(entry => (
                  <tr key={entry.sourceId} className="border-b border-line last:border-b-0">
                    <th scope="row" className="py-2 pr-4 font-medium">
                      <button type="button" className="hover:underline" onClick={() => openMarketplace(entry.sourceId)}>
                        {entry.name}
                      </button>
                    </th>
                    <td className="py-2 pr-4">
                      {entry.marketplaceFreshness?.kind === "verified-update"
                        ? <time dateTime={entry.marketplaceFreshness.at}>{formatDateTurkish(entry.marketplaceFreshness.at, "Europe/Istanbul")}</time>
                        : "—"}
                    </td>
                    <td className="py-2 pr-4 tabular-nums">{entry.marketplaceCoverage?.addedProducts ?? "—"}</td>
                    <td className="py-2">
                      {entry.refreshAttempt ? (
                        <>
                          <time dateTime={entry.refreshAttempt.at}>{formatDateTurkish(entry.refreshAttempt.at, "Europe/Istanbul")}</time>
                          {" · "}{entry.refreshAttempt.outcome === "updated" && entry.marketplaceCoverage?.status === "PARTIAL"
                            ? "Kısmen güncellendi" : refreshLabels[entry.refreshAttempt.outcome]}
                          {entry.refreshAttempt.outcome === "access" && entry.refreshAttempt.retryAt &&
                            Date.parse(entry.refreshAttempt.retryAt) > Date.now() && (
                            <div className="text-xs text-ink-muted">
                              En erken yeniden deneme{" "}
                              <time dateTime={entry.refreshAttempt.retryAt}>
                                {formatDateTurkish(entry.refreshAttempt.retryAt, "Europe/Istanbul")}
                              </time>
                            </div>
                          )}
                        </>
                      ) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
