import { useEffect, useState } from "react";
import { useTeamAccount } from "../team/TeamAccountProvider";
import { teamClient } from "../team/teamClient";
import type { ResearchPayload, SeasonId, Source, Visual } from "./seasonDossiers";

const sourceColor: Record<Source["type"], string> = {
  Defile: "bg-[#e7e8e0] text-[#343d2d]",
  Öngörü: "bg-[#e8e5df] text-[#544a40]",
  Malzeme: "bg-[#e8ddd4] text-[#6a4835]",
  Ürün: "bg-[#e1e8e7] text-[#345150]",
  "Sosyal keşif": "bg-[#eee5e7] text-[#694a58]",
};

function SourceLink({ source }: { source: Source }) {
  return (
    <li className="flex flex-col gap-1 border-t border-line py-3 sm:flex-row sm:items-baseline sm:gap-3">
      <span className={`w-fit shrink-0 px-2 py-1 text-[9px] uppercase tracking-[0.1em] ${sourceColor[source.type]}`}>{source.type}</span>
      <div>
        <a href={source.url} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold underline decoration-line underline-offset-4 hover:decoration-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
          {source.label} ↗
        </a>
        <p className="mt-1 text-xs leading-5 text-ink-muted">{source.scope}</p>
      </div>
    </li>
  );
}

function ResearchImage({ visual, large = false }: { visual: Visual; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  return (
    <figure className="min-w-0 bg-white">
      <a href={visual.url} target="_blank" rel="noopener noreferrer" aria-label={`${visual.label} kaynak sayfasını aç`} className="group block focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
        <div className={`relative overflow-hidden bg-[#ece9e3] ${large ? "aspect-[5/4] sm:aspect-[4/3]" : "aspect-[4/5]"}`}>
          {failed ? (
            <div className="flex h-full items-center justify-center p-6 text-center text-xs leading-5 text-ink-muted">Görsel şu anda açılamıyor. Kaynağı gör ↗</div>
          ) : (
            <img src={visual.image} alt={visual.label} loading={large ? "eager" : "lazy"} decoding="async" onError={() => setFailed(true)}
              className="h-full w-full object-contain transition-transform duration-500 group-hover:scale-[1.025]" />
          )}
          <span className="absolute left-2 top-2 bg-cream/95 px-2 py-1 text-[9px] font-semibold uppercase tracking-[0.08em] text-ink sm:left-3 sm:top-3">{visual.type}</span>
        </div>
      </a>
      <figcaption className="px-1 py-3 text-xs leading-5">
        <a href={visual.url} target="_blank" rel="noopener noreferrer" className="font-semibold underline decoration-line underline-offset-4 hover:decoration-ink">{visual.label} ↗</a>
        <span className="block text-ink-muted">{visual.note}</span>
      </figcaption>
    </figure>
  );
}

function seasonFromHash(): SeasonId {
  const hash = typeof window === "undefined" ? "" : window.location.hash;
  return hash === "#trend-summer" ? "summer" : hash === "#trend-autumn" ? "autumn" : hash === "#trend-winter" ? "winter" : "spring";
}

export default function TrendResearch() {
  const { member } = useTeamAccount();
  const [research, setResearch] = useState<ResearchPayload | null>(null);
  const [error, setError] = useState("");
  const [activeId, setActiveId] = useState<SeasonId>(seasonFromHash);
  useEffect(() => {
    if (!member || !teamClient) return;
    let live = true;
    void teamClient.from("capone_2027_season_dossiers").select("content").eq("id", "2027").single()
      .then(({ data, error: fetchError }) => {
        if (!live) return;
        const content = data?.content as ResearchPayload | undefined;
        if (fetchError || !content || !Array.isArray(content.seasons) || content.seasons.length !== 4 || !Array.isArray(content.researchSources)) {
          setError("Sezon araştırması şu anda açılamıyor. Üyelik oturumunu yenileyip tekrar dene.");
        } else {
          setResearch(content);
        }
      });
    return () => { live = false; };
  }, [member?.user_id]);

  if (error) return <p role="alert" className="mx-auto max-w-7xl px-4 py-16 text-sm">{error}</p>;
  if (!research) return <p role="status" className="mx-auto max-w-7xl px-4 py-16 text-sm text-ink-muted">2027 sezon araştırması yükleniyor…</p>;

  const { seasons, researchSources } = research;
  const active = seasons.find((season) => season.id === activeId) ?? seasons[0];
  const featured = active.stories[0].visuals[0];

  function selectSeason(id: SeasonId) {
    setActiveId(id);
    window.history.replaceState(window.history.state, "", `?view=trend-research#trend-${id}`);
    document.getElementById("season-dossier")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <section className="mx-auto max-w-7xl px-4 pb-14 pt-7 sm:px-6 sm:pt-10">
      <header className="grid gap-6 border-b border-ink pb-8 lg:grid-cols-[1fr_auto] lg:items-end">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-ink-muted">CAPONE LAB / KADIN AYAKKABISI / 2027</p>
          <h1 className="mt-3 max-w-3xl font-serif text-5xl leading-[0.95] tracking-tight sm:text-6xl lg:text-7xl">Sezonların içinde<br /><em>ayakkabı araştırması</em></h1>
          <p className="mt-5 max-w-2xl text-sm leading-7 text-ink-muted">Görseller, kalıp yorumları, renkler, kombinler ve numune kararları doğrudan bu sayfada. Her ürünün fotoğrafı kendi kaynağına açılır.</p>
        </div>
        <p className="max-w-xs border-l border-line pl-4 text-xs leading-5 text-ink-muted">17 Aralık 2026 araştırma kaydı<br />SS27: ilkbahar ve yaz · AW27/28: sonbahar ve kış<br />Sezon içi ayırım CAPONE yorumudur.</p>
      </header>

      <nav aria-label="2027 sezonları" className="mt-6 grid grid-cols-2 gap-2 lg:grid-cols-4" role="tablist">
        {seasons.map((season, index) => (
          <button key={season.id} type="button" role="tab" id={`tab-${season.id}`} aria-selected={season.id === activeId} aria-controls="season-dossier" onClick={() => selectSeason(season.id)}
            className={`touch-target min-h-28 border p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${season.id === activeId ? "border-ink bg-ink text-cream" : "border-line bg-white/50 hover:border-ink"}`}>
            <span className={`block text-[10px] tracking-[0.2em] ${season.id === activeId ? "text-cream/60" : "text-ink-faint"}`}>0{index + 1} / {season.period.split(" /")[0]}</span>
            <span className="mt-4 block font-serif text-2xl leading-none sm:text-3xl">{season.title}</span>
            <span className={`mt-2 block text-[10px] ${season.id === activeId ? "text-cream/70" : "text-ink-muted"}`}>{season.period.split(" / ")[1]}</span>
          </button>
        ))}
      </nav>

      <div id="season-dossier" role="tabpanel" aria-labelledby={`tab-${activeId}`} className="scroll-mt-24">
        <div className="mt-8 grid overflow-hidden border border-line bg-white lg:grid-cols-[0.88fr_1.12fr]">
          <div className="flex flex-col justify-between p-6 sm:p-9 lg:p-11">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-muted">{active.period} / SEZON DOSYASI</p>
              <h2 className="mt-4 font-serif text-5xl leading-none sm:text-6xl">{active.title}</h2>
              <p className="mt-5 max-w-lg text-base leading-7">{active.intro}</p>
              <p className="mt-5 max-w-lg text-sm leading-6 text-ink-muted">{active.editorial}</p>
            </div>
            <div className="mt-8 border-t border-line pt-5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-muted">Kanıt düzeyi</p>
              <p className="mt-2 text-xs leading-5">{active.status}</p>
            </div>
          </div>
          <div className="border-t border-line p-3 lg:border-l lg:border-t-0"><ResearchImage key={featured.image} visual={featured} large /></div>
        </div>

        <div className="grid gap-0 border-b border-line py-8 lg:grid-cols-[1fr_1.15fr] lg:gap-10">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-muted">CAPONE RENK YÖNÜ / EKRAN TEMSİLİ</p>
            <div className="mt-3 grid grid-cols-4 gap-2">
              {active.palette.map((color) => (
                <div key={color.name}>
                  <div className="aspect-[5/3] border border-black/10" style={{ backgroundColor: color.hex }} aria-hidden="true" />
                  <p className="mt-1 text-[10px] text-ink-muted">{color.name}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="mt-7 lg:mt-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-muted">BU SEZON İÇİN ÜÇ KARAR</p>
            <ol className="mt-3 grid gap-2 sm:grid-cols-3">
              {active.decisions.map((decision, index) => <li key={decision} className="border-l border-ink pl-3 text-xs leading-5"><span className="block text-ink-faint">0{index + 1}</span>{decision}</li>)}
            </ol>
          </div>
        </div>

        {active.stories.map((story, index) => {
          const visuals = index === 0 ? story.visuals.slice(1) : story.visuals;
          return (
            <article key={story.number} className="border-b border-line py-10 sm:py-14">
              <div className="grid gap-5 lg:grid-cols-[0.45fr_1fr] lg:gap-10">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-muted">{story.number}</p>
                  <h3 className="mt-3 max-w-md font-serif text-4xl leading-[1.04] sm:text-5xl">{story.title}</h3>
                </div>
                <p className="max-w-3xl border-l-2 border-ink pl-5 text-sm leading-7 sm:text-base">{story.thesis}</p>
              </div>
              <div className={`mt-7 grid gap-3 ${visuals.length === 2 ? "grid-cols-2" : "grid-cols-2 lg:grid-cols-3"}`}>
                {visuals.map((visual) => <ResearchImage key={`${story.number}-${visual.image}`} visual={visual} />)}
              </div>
              {index === 0 && <p className="mt-1 text-[11px] leading-5 text-ink-muted">Bu başlığın ilk ürün fotoğrafı yukarıdaki sezon açılışında yer alıyor.</p>}
              <div className="mt-8 grid gap-x-9 gap-y-6 bg-cream-dark p-5 sm:grid-cols-2 sm:p-7">
                <div><h4 className="text-[10px] font-bold uppercase tracking-[0.14em]">Kalıp / yapı</h4><p className="mt-2 text-sm leading-6 text-ink-muted">{story.shape}</p></div>
                <div><h4 className="text-[10px] font-bold uppercase tracking-[0.14em]">Renk</h4><p className="mt-2 text-sm leading-6 text-ink-muted">{story.colors}</p></div>
                <div><h4 className="text-[10px] font-bold uppercase tracking-[0.14em]">Kombin denemesi</h4><p className="mt-2 text-sm leading-6 text-ink-muted">{story.styling}</p></div>
                <div><h4 className="text-[10px] font-bold uppercase tracking-[0.14em]">Numune kararı</h4><p className="mt-2 text-sm leading-6 text-ink-muted">{story.prototype}</p></div>
              </div>
              <div className="mt-6 grid gap-6 lg:grid-cols-[0.75fr_1fr] lg:gap-10">
                <p className="border-l-2 border-[#ab7c61] pl-4 text-xs leading-6 text-ink-muted"><strong className="block text-ink">Kanıtın sınırı</strong>{story.caution}</p>
                <div><h4 className="mb-1 text-[10px] font-bold uppercase tracking-[0.15em]">Kaynağa git / kontrol et</h4><ul>{story.sources.map((source) => <SourceLink key={source.url} source={source} />)}</ul></div>
              </div>
            </article>
          );
        })}
      </div>

      <section className="mt-12 border-t border-ink pt-7" aria-labelledby="source-desk-title">
        <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-ink-muted">ARAŞTIRMA MASASI</p>
        <h2 id="source-desk-title" className="mt-2 font-serif text-3xl sm:text-4xl">Kaynakların görevi farklı</h2>
        <p className="mt-3 max-w-3xl text-sm leading-6 text-ink-muted">Podyum, ürün sayfası, malzeme fuarı, tahmin ve sosyal medya aynı kanıt değildir. Instagram ile Pinterest'te yeni biçimler keşfedilir; ürün yapısı resmî marka sayfasında doğrulanır. Ayrıntılı ücretli raporları erişimimiz varmış gibi aktarmıyoruz.</p>
        <ul className="mt-6 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">{researchSources.map((source) => <SourceLink key={source.url} source={source} />)}</ul>
      </section>
    </section>
  );
}
