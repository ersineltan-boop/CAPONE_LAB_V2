import { loadCatalogSummary } from "../../catalog/catalogClient";
import { CatalogFreshnessLine } from "../../catalog/CatalogFreshnessLine";
import { CatalogErrorState, CatalogLoadingState } from "../../catalog/CatalogStatus";
import { useCatalogResource } from "../../catalog/useCatalogResource";
import { formatDateTurkish } from "../../presentation/turkishDates";
import { UI_COPY } from "../../presentation/turkishLabels";
import { BRAND_CARD_SIZES, resolveDisplayImage } from "../../images/resolveImageQuality";
import ImagePlaceholder from "../radar/ImagePlaceholder";

const refreshLabels = {
  updated: "Güncellendi",
  access: "Kaynağa erişilemedi",
  verification: "Doğrulama tamamlanamadı",
  error: "Güncelleme tamamlanamadı",
};

interface MarketplacesIndexProps {
  onSelectMarketplace: (marketplaceId: string) => void;
}

export default function MarketplacesIndex({ onSelectMarketplace }: MarketplacesIndexProps) {
  const { state, retry } = useCatalogResource(() => loadCatalogSummary(), []);

  if (state.status === "loading") {
    return <CatalogLoadingState message={UI_COPY.appLoading} />;
  }
  if (state.status === "error") {
    return <CatalogErrorState onRetry={retry} />;
  }

  const visible = state.data.marketplaces.filter((item) => item.productCount > 0);

  return (
    <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="space-y-5">
        <div>
          <h2 className="font-serif text-2xl font-medium tracking-wide sm:text-3xl">
            {UI_COPY.marketplacesTitle}
          </h2>
          <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
            {UI_COPY.marketplacesSubtitle}
          </p>
        </div>

        {visible.length > 0 && (
          <details className="border border-line bg-white/40 p-4">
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
                        <button type="button" className="hover:underline" onClick={() => onSelectMarketplace(entry.sourceId)}>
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
                            {" · "}{refreshLabels[entry.refreshAttempt.outcome]}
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

        {visible.length === 0 ? (
          <p className="border border-line bg-white/30 px-4 py-8 text-center text-[11px] text-ink-muted">
            {UI_COPY.marketplaceEmpty}
          </p>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2">
            {visible.map((entry) => {
              const hero = entry.images[0]
                ? resolveDisplayImage(entry.images[0], BRAND_CARD_SIZES)
                : null;
              return (
                <button
                  key={entry.sourceId}
                  type="button"
                  onClick={() => onSelectMarketplace(entry.sourceId)}
                  className="overflow-hidden border border-line bg-white/40 text-left transition-colors hover:border-ink"
                >
                  <div className="relative aspect-[16/9] overflow-hidden bg-cream">
                    {hero ? (
                      <img
                        src={hero.src}
                        srcSet={hero.srcSet}
                        sizes={hero.sizes}
                        alt={entry.name}
                        className="h-full w-full object-contain object-center"
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <ImagePlaceholder alt={entry.name} label={UI_COPY.noImage} />
                    )}
                  </div>
                  <div className="space-y-1 p-4">
                    <h3 className="font-serif text-xl tracking-wide">{entry.name}</h3>
                    <p className="text-[11px] text-ink-muted">
                      {UI_COPY.productsCount(entry.productCount)} · {entry.brandCount} marka ·{" "}
                      {entry.categoryCount} kategori
                    </p>
                    <CatalogFreshnessLine
                      freshness={entry.marketplaceFreshness}
                      productCheckLabel="Pazaryerinde son ürün kontrolü"
                    />
                    {entry.verifiedNewCount > 0 && (
                      <p className="text-[10px] text-ink-faint">
                        {UI_COPY.newCount(entry.verifiedNewCount)}
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
