import { useState, type ChangeEvent } from "react";
import { useTeamAccount } from "../team/TeamAccountProvider";
import { teamClient } from "../team/teamClient";
import { SEASON_REPORT_BUCKET, type SeasonReport } from "./seasonReports";
import { seasons, trends } from "./trends";

export default function SeasonReportCard({ report }: { report: SeasonReport }) {
  const account = useTeamAccount();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [imageFailed, setImageFailed] = useState(false);
  const title = seasons.find((season) => season.id === report.id)?.title ?? report.id;
  const visual = trends.find((trend) => trend.season === report.id)?.visual;

  async function download() {
    if (!teamClient || !account.member || busy) return;
    setBusy(true); setMessage("");
    try {
      // Private Storage download carries the member's JWT; never expose a public or signed URL.
      const { data, error } = await teamClient.storage.from(SEASON_REPORT_BUCKET).download(report.path);
      if (error || !data) throw new Error("Bu dosya henüz özel arşive yüklenmedi veya erişim doğrulanamadı.");
      const url = URL.createObjectURL(data);
      const link = document.createElement("a");
      link.href = url; link.download = report.filename;
      document.body.append(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setMessage("PDF indirildi.");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Dosya açılamadı.");
    } finally { setBusy(false); }
  }

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !teamClient || account.member?.role !== "owner" || busy) return;
    setMessage("");
    if (file.name !== report.filename || file.size > 10 * 1024 * 1024 ||
        (await file.slice(0, 5).text()) !== "%PDF-") {
      setMessage(`Bu sezon için ${report.filename} dosyasını seç.`);
      return;
    }
    setBusy(true);
    try {
      const { error } = await teamClient.storage.from(SEASON_REPORT_BUCKET)
        .upload(report.path, file, { contentType: "application/pdf", upsert: true });
      if (error) throw new Error("Özel arşive yükleme başarısız. Yönetici hesabıyla yeniden dene.");
      setMessage("Dosya CAPONE üyelerine açıldı.");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Yükleme başarısız.");
    } finally { setBusy(false); }
  }

  return (
    <article className="flex h-full flex-col border border-line bg-white/70 p-5 sm:p-6">
      {visual && (
        <a href={visual.sourceUrl} target="_blank" rel="noopener noreferrer" className="mb-5 block border border-line bg-white"
          aria-label={`${title} görselini kaynağında aç`}>
          {imageFailed ? (
            <span className="flex aspect-[4/3] items-center justify-center p-5 text-center text-xs text-ink-muted">Görsel yüklenemedi · kaynağa git ↗</span>
          ) : (
            <img src={visual.imageUrl} alt={visual.alt} loading="lazy" decoding="async"
              className="aspect-[4/3] w-full object-contain" onError={() => setImageFailed(true)} />
          )}
          <span className="block border-t border-line p-2 text-[10px] leading-4 text-ink-muted">{visual.source} · {visual.type === "material" ? "Malzeme" : "Ürün"} örneği ↗</span>
        </a>
      )}
      <p className="text-[10px] font-medium uppercase tracking-[0.15em] text-ink-faint">{report.pages} sayfa · üyelere özel</p>
      <h4 className="mt-3 font-serif text-2xl text-ink">{title}</h4>
      <p className="mt-3 text-sm leading-6 text-ink">{report.lead}</p>
      <ul className="mt-4 space-y-1.5 text-xs leading-5 text-ink-muted">
        {report.focus.map((point) => <li key={point}>• {point}</li>)}
      </ul>
      <p className="mt-4 text-xs leading-5 text-ink-muted"><strong className="text-ink">Kanıt:</strong> {report.evidence}</p>
      <div className="mt-auto pt-6">
        <button type="button" disabled={busy} onClick={() => void download()}
          className="touch-target w-full border border-ink bg-ink px-4 py-3 text-xs font-medium text-white disabled:opacity-50">
          {busy ? "İşleniyor…" : "Görsel PDF’yi indir"}
        </button>
        {account.member?.role === "owner" && (
          <label className="mt-3 block cursor-pointer text-xs text-ink-muted underline underline-offset-2">
            Yönetici: bu sezonun PDF’sini özel arşive yükle
            <input type="file" accept="application/pdf,.pdf" className="sr-only" disabled={busy}
              onChange={(event) => void upload(event)} />
          </label>
        )}
        {message && <p role="status" className="mt-2 text-xs leading-5 text-ink-muted">{message}</p>}
      </div>
    </article>
  );
}
