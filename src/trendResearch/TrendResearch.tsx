import { useState } from "react";
import { researchDate, seasons, trends, type TrendEvidence, type TrendVisual } from "./trends";
import { deepDive } from "./deepDive";
import SeasonReportCard from "./SeasonReportCard";
import { seasonReports } from "./seasonReports";

const KIND_CLASS: Record<TrendEvidence["kind"], string> = {
  "Öngörü": "bg-stone-100 text-stone-700",
  "Defile": "bg-blue-50 text-blue-900",
  "Malzeme": "bg-amber-50 text-amber-900",
  "Talep": "bg-emerald-50 text-emerald-900",
};

function SourceVisual({ visual }: { visual: TrendVisual }) {
  const [failed, setFailed] = useState(false);
  return (
    <figure className="overflow-hidden border border-line bg-white">
      <a href={visual.sourceUrl} target="_blank" rel="noopener noreferrer"
        className="block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        aria-label={`${visual.source} görselini kaynağında aç`}>
        {failed ? (
          <div className="flex aspect-[4/3] items-center justify-center bg-cream-dark p-6 text-center text-sm text-ink-muted">
            Görsel yüklenemedi. Kaynak sayfasını aç ↗
          </div>
        ) : (
          <img src={visual.imageUrl} alt={visual.alt} loading="lazy" decoding="async"
            onError={() => setFailed(true)}
            className="aspect-[4/3] w-full bg-white object-contain" />
        )}
      </a>
      <figcaption className="border-t border-line px-3 py-2.5 text-xs leading-5 text-ink-muted">
        <span className="font-semibold text-ink">{visual.type === "product" ? "Ürün örneği" : "Malzeme görseli"} · {visual.source}</span>
        <span className="block">{visual.caption}</span>
      </figcaption>
    </figure>
  );
}

export default function TrendResearch() {
  return (
    <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="border-b border-line pb-7">
        <p className="text-[10px] uppercase tracking-[0.18em] text-ink-faint">CAPONE LAB · Araştırma kaydı</p>
        <h2 className="mt-2 font-serif text-3xl tracking-wide text-ink sm:text-4xl">Dört Sezon Trend Takibi</h2>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-ink-muted">
          Kadın ayakkabısında 2027 için araştırılan yönler. Her başlıkta farklı kalıp ve yüzey örnekleri, renk yönü, CAPONE kombin denemesi ve kaynaklar yer alır.
        </p>
        <p className="mt-3 text-xs text-ink-muted">Araştırma tarihi: <strong className="font-medium text-ink">{researchDate}</strong> · Sezon dosyaları tarihli araştırma kayıtlarıdır; haftalık sonuçlar henüz otomatik aktarılmıyor.</p>
      </div>

      <nav aria-label="Sezonlara geç" className="mt-5 flex flex-wrap gap-2">
        {seasons.map((season) => (
          <a key={season.id} href={`#trend-${season.id}`}
            className="touch-target border border-line px-3 py-2 text-xs hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
            {season.title}
          </a>
        ))}
      </nav>

      <div className="mt-9">
        <p className="text-[10px] uppercase tracking-[0.16em] text-ink-faint">CAPONE LAB · özel araştırma dosyaları</p>
        <h3 className="mt-1 font-serif text-2xl text-ink">Dört mevsim, dört görsel dosya</h3>
        <p className="mt-2 max-w-3xl text-xs leading-5 text-ink-muted">
          Fotoğraflar kaynağına bağlanır. PDF’ler yalnız doğrulanmış CAPONE üyelerine indirilir; İlkbahar ve Yaz SS27, Sonbahar ve Kış ise AW27/28 erken araştırmasıdır.
        </p>
        <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {seasonReports.map((report) => <SeasonReportCard key={report.id} report={report} />)}
        </div>
      </div>

      <div className="mt-8 grid gap-3 border-y border-line py-5 text-xs leading-5 text-ink-muted sm:grid-cols-3">
        <p><strong className="block text-sm text-ink">Kaynak türü</strong> Öngörü, defile, malzeme ve talep ayrı değerlendirilir.</p>
        <p><strong className="block text-sm text-ink">Sezon ayrımı</strong> SS27 ile AW27/28 yayınlarını dört ticari sezona ayırmak CAPONE yorumudur.</p>
        <p><strong className="block text-sm text-ink">Görselin anlamı</strong> Mevcut ürün fotoğrafları form örneğidir; 2027 koleksiyonunu veya talebi kanıtlamaz. Malzeme görselleri bitmiş ayakkabı değildir. Kombinler CAPONE önerisidir.</p>
      </div>

      {seasons.map((season) => (
        <section key={season.id} id={`trend-${season.id}`} aria-labelledby={`heading-${season.id}`}
          className="scroll-mt-52 sm:scroll-mt-28 border-b border-line py-9">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-[10px] uppercase tracking-[0.16em] text-ink-faint">{season.sourceSeason} · CAPONE sezonu</p>
              <h3 id={`heading-${season.id}`} className="mt-1 font-serif text-2xl text-ink">{season.title}</h3>
              <p className="mt-2 max-w-3xl text-xs leading-5 text-ink-muted">{season.context}</p>
            </div>
            <p className="text-[10px] uppercase tracking-widest text-ink-faint">{trends.filter((trend) => trend.season === season.id).length} araştırma notu</p>
          </div>
          <div className="grid items-start gap-5">
            {trends.filter((trend) => trend.season === season.id).map((trend) => (
              <article key={trend.id} id={trend.id} className="border border-line bg-white/40 p-5 sm:p-6">
                <div className="mb-5 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                  {[trend.visual, ...deepDive[trend.id].examples].map((visual) => (
                    <SourceVisual key={visual.sourceUrl} visual={visual} />
                  ))}
                </div>
                <p className="text-[10px] font-medium uppercase tracking-[0.13em] text-ink-muted">{trend.assessment}</p>
                <h4 className="mt-2 font-serif text-xl leading-snug text-ink sm:text-2xl">{trend.title}</h4>
                <p className="mt-3 text-sm leading-6 text-ink">{trend.detail}</p>
                <div className="mt-4 space-y-3 bg-cream-dark p-4 text-sm leading-6">
                  <p><strong className="block font-semibold">Kalıp ve yapı karşılaştırması</strong>{deepDive[trend.id].shape}</p>
                  <div>
                    <strong className="block font-semibold">Renk yönleri ve örnekler</strong>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {deepDive[trend.id].colors.map((color) => <span key={color} className="border border-line bg-white px-2 py-0.5 text-xs">{color}</span>)}
                    </div>
                  </div>
                  <p><strong className="block font-semibold">Kombin denemesi</strong>{deepDive[trend.id].styling}{" "}
                    <a href={deepDive[trend.id].stylingSource} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">İlgili kaynak ↗</a>
                  </p>
                </div>
                <div className="mt-5 space-y-3 border-l-2 border-ink pl-3 text-sm leading-6">
                  <p><strong className="block font-semibold">Kanıtın sınırı</strong>{trend.limitation}</p>
                  <p><strong className="block font-semibold">Sonraki kontrol</strong>{trend.nextCheck}</p>
                </div>
                <div className="mt-5 border-t border-line pt-4">
                  <h5 className="text-xs font-semibold uppercase tracking-[0.12em]">Kaynaklar</h5>
                  <ul className="mt-3 space-y-3">
                    {trend.evidence.map((source) => (
                      <li key={source.url} className="text-xs leading-5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`px-2 py-0.5 text-[10px] font-medium ${KIND_CLASS[source.kind]}`}>{source.kind}</span>
                          <a href={source.url} target="_blank" rel="noopener noreferrer" className="font-medium text-ink underline underline-offset-2 hover:no-underline">{source.label}</a>
                          <span className="text-ink-faint">{source.published}</span>
                        </div>
                        <p className="mt-1 text-ink-muted">{source.scope}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
      <p className="py-6 text-xs leading-5 text-ink-muted">
        Kaynaklar aynı veriyi aktarıyorsa ayrı talep kanıtı sayılmaz. Future Snoops'un tam görselli raporu platform üyeliği gerektirir. MICAM × Livetrend rehberindeki yapay zekâ görselleri resmî ürün fotoğrafı olarak kullanılmaz.
      </p>
    </section>
  );
}
