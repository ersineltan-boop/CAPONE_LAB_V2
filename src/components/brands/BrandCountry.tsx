import { brandCardCountryGroup, brandCardCountryLabel } from "../../catalog/brandIndexFromSummary";
import type { CatalogBrandSummary } from "../../catalog/types";

const flags: Record<string, string> = {
  abd: "US", almanya: "DE", avustralya: "AU", belcika: "BE", brezilya: "BR",
  bulgaristan: "BG", cekya: "CZ", danimarka: "DK", fransa: "FR", "guney-kore": "KR",
  ingiltere: "GB", ispanya: "ES", isvec: "SE", isvicre: "CH", italya: "IT",
  portekiz: "PT", singapur: "SG", turkiye: "TR", yunanistan: "GR",
};

export default function BrandCountry({ card }: { card: CatalogBrandSummary }) {
  const code = flags[brandCardCountryGroup(card)];
  return <CountryLabel code={code} label={brandCardCountryLabel(card)} />;
}

export function CountryLabel({ code, label }: { code?: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5 text-[11px] leading-snug text-ink-muted">
      {code && (
        <svg width="15" height="10" className="shrink-0 rounded-[1px] ring-1 ring-black/5" aria-hidden="true">
          <use href={`/icons/brand-flags.svg#${code}`} />
        </svg>
      )}
      {label}
    </span>
  );
}
