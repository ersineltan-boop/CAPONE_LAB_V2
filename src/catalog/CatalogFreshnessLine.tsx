import { formatDateTurkish } from "../presentation/turkishDates";
import type { CatalogSourceFreshness } from "./types";

const directoryDate = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Istanbul",
});

export function BrandDirectoryDate({ freshness }: { freshness?: CatalogSourceFreshness }) {
  const timestamp = Date.parse(freshness?.at ?? "");
  if (!freshness || !Number.isFinite(timestamp)) return <>Tarih bilgisi yok</>;
  const verified = freshness.kind === "verified-update";
  return (
    <span title={verified ? "Son doğrulanmış güncelleme" : "Resmî sitede son ürün kontrolü"}>
      {verified ? "Güncelleme" : "Ürün kontrolü"} ·{" "}
      <time className="whitespace-nowrap" dateTime={freshness.at}>{directoryDate.format(timestamp)}</time>
    </span>
  );
}

interface CatalogFreshnessLineProps {
  freshness?: CatalogSourceFreshness;
  productCheckLabel: string;
}

export function CatalogFreshnessLine({ freshness, productCheckLabel }: CatalogFreshnessLineProps) {
  return (
    <p className="text-xs text-ink-muted">
      {freshness ? (
        <>
          {freshness.kind === "verified-update" ? "Son doğrulanmış güncelleme" : productCheckLabel}{" "}
          <time dateTime={freshness.at}>{formatDateTurkish(freshness.at, "Europe/Istanbul")}</time>
        </>
      ) : "Son doğrulanmış güncelleme tarihi bulunamadı."}
    </p>
  );
}
