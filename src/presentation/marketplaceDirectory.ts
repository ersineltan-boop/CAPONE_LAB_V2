import type { CatalogMarketplaceSummary } from "../catalog/types";
import { getMarketplaceById } from "../registry/data/marketplaces";

const countries: Record<string, string> = {
  AE: "Birleşik Arap Emirlikleri",
  CA: "Kanada",
  DE: "Almanya",
  FR: "Fransa",
  GB: "Birleşik Krallık",
  IT: "İtalya",
  US: "ABD",
};

export function marketplaceCountry(entry: CatalogMarketplaceSummary) {
  const raw = (entry.country || getMarketplaceById(entry.sourceId)?.country || "").trim().toUpperCase();
  const code = raw === "UK" ? "GB" : raw;
  return { code: countries[code] ? code : undefined, label: countries[code] ?? "Belirtilmemiş" };
}

export function marketplaceDirectory(entries: CatalogMarketplaceSummary[], query = "", country = "") {
  const key = (s: string) => s.toLowerCase().replaceAll("ı", "i").normalize("NFKD").replace(/[^a-z0-9]/g, "");
  const search = key(query);
  return entries.filter((entry) =>
    entry.productCount > 0 &&
    (!country || marketplaceCountry(entry).code === country) &&
    (!search || key(entry.name).includes(search))
  ).sort((a, b) => a.name.localeCompare(b.name, "tr", { numeric: true, sensitivity: "base" }));
}
