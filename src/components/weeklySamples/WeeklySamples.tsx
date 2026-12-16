import { useState } from "react";

import { useSavedSampleUrls } from "./sampleSaves";

import ImagePlaceholder from "../radar/ImagePlaceholder";
import { selectionKey, weeklySelections, type SampleIdea } from "./selections";

const TREND_SOURCES = [
  { name: "Tagwalk", url: "https://www.tag-walk.com/", use: "Defile, model ve detay taraması", rhythm: "Haftalık" },
  { name: "Vogue Runway", url: "https://www.vogue.com/fashion-shows", use: "Koleksiyon ve ayakkabı görünümleri", rhythm: "Haftalık" },
  { name: "The Impression", url: "https://theimpression.com/", use: "Defile ve sektör bağlamı", rhythm: "Haftalık" },
  { name: "Pinterest Trends", url: "https://trends.pinterest.com/", use: "Arama ilgisi ve renk ipuçları", rhythm: "Haftalık" },
  { name: "Google Trends", url: "https://trends.google.com/trends/", use: "Arama ilgisi karşılaştırması", rhythm: "Haftalık" },
  { name: "Lyst Index", url: "https://www.lyst.com/the-lyst-index/", use: "Çeyreklik talep kontrolü", rhythm: "Çeyreklik" },
] as const;

function RelatedModels({ idea }: { idea: SampleIdea }) {
  const models = idea.relatedModels ?? [];
  if (models.length === 0) return null;

  return (
    <div className="space-y-2 border-t border-line pt-3">
      <p className="text-[10px] font-medium uppercase tracking-[0.12em]">İncelenmiş benzer ürünler</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {models.map((model) => (
          <a key={model.sourceUrl} href={model.sourceUrl} target="_blank" rel="noopener noreferrer"
            className="block border border-line p-2 hover:border-ink">
            <div className="aspect-[5/3] bg-cream">
              <img src={model.imageUrl} alt={`${model.brand} ${model.model}`} loading="lazy"
                className="h-full w-full object-contain" />
            </div>
            <p className="mt-2 text-[11px] font-medium">{model.brand} · {model.model}</p>
            <p className="mt-1 text-[10px] text-ink-muted">Ortak detay: {model.sharedDetail}</p>
          </a>
        ))}
      </div>
    </div>
  );
}

function SampleCard({ idea, saved, onToggleSaved }: {
  idea: SampleIdea;
  saved: boolean;
  onToggleSaved: () => void;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const [activeImage, setActiveImage] = useState(0);
  const [showRelated, setShowRelated] = useState(false);
  const photos = [idea.imageUrl, ...(idea.imageUrls ?? [])];

  return (
    <article className="group overflow-hidden border border-line bg-white/40 transition-colors hover:border-ink">
      <div className="relative aspect-[5/4] overflow-hidden bg-cream">
        {imageFailed ? (
          <ImagePlaceholder alt={idea.brand} label="Görsel açılamadı" />
        ) : (
          <img
            src={photos[activeImage]}
            alt={`${idea.brand} ${idea.model} · Görsel ${activeImage + 1}`}
            loading="lazy"
            decoding="async"
            onError={() => setImageFailed(true)}
            className="h-full w-full object-contain object-center"
          />
        )}
      </div>
      {photos.length > 1 ? (
        <div className="flex gap-2 border-b border-line p-3" aria-label={`${idea.model} fotoğrafları`}>
          {photos.map((photo, index) => (
            <button key={photo} type="button" aria-label={`Görsel ${index + 1} / ${photos.length}`}
              aria-pressed={activeImage === index}
              onClick={() => { setActiveImage(index); setImageFailed(false); }}
              className={`h-16 w-16 shrink-0 border bg-cream p-1 ${activeImage === index ? "border-ink" : "border-line hover:border-ink"}`}>
              <img src={photo} alt="" loading="lazy" className="h-full w-full object-contain" />
            </button>
          ))}
        </div>
      ) : null}

      <div className="space-y-3 p-4">
        <div>
          <p className="text-[9px] uppercase tracking-[0.16em] text-ink-faint">{idea.brand}</p>
          <h3 className="mt-1 font-serif text-xl tracking-wide text-ink">{idea.model}</h3>
        </div>
        <p className="text-xs leading-5 text-ink-muted">{idea.detail}</p>
        <div className="border-l-2 border-ink pl-3 text-sm leading-6 text-ink">
          <p className="font-semibold text-ink">Neden seçildi?</p>
          <p>{idea.reason || "Bu eski seçki için gerekçe kaydı bulunmuyor."}</p>
          {idea.evidence && idea.evidence.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-muted">
              {idea.evidence.map((source) => (
                <a key={source.url} href={source.url} target="_blank" rel="noopener noreferrer"
                  className="underline underline-offset-2">{source.label}</a>
              ))}
            </div>
          ) : null}
        </div>
        <p className="text-[10px] text-ink">
          <span className="font-medium uppercase tracking-[0.12em]">Renkler</span>
          {` · ${idea.colors.join(" / ")}`}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" aria-pressed={saved} onClick={onToggleSaved}
            className={`touch-target border px-3 py-2 text-xs ${saved ? "border-ink bg-ink text-cream" : "border-line text-ink hover:border-ink"}`}>
            {saved ? "Kaydedildi · Kaldır" : "Kaydet"}
          </button>
          {idea.relatedModels?.length ? (
            <button type="button" aria-expanded={showRelated} onClick={() => setShowRelated(!showRelated)}
              className="touch-target border border-line px-3 py-2 text-xs hover:border-ink">
              {showRelated ? "Benzerleri kapat" : "Benzer modeller"}
            </button>
          ) : null}
        </div>
        <a href={idea.sourceUrl} target="_blank" rel="noopener noreferrer"
          className="inline-block text-[10px] font-medium uppercase tracking-[0.12em] underline underline-offset-4">
          Resmî görsel referansı
        </a>
        {showRelated && <RelatedModels idea={idea} />}
      </div>
    </article>
  );
}

export default function WeeklySamples() {
  const [selectedKey, setSelectedKey] = useState(selectionKey(weeklySelections[0]!));
  const { urls: savedUrls, toggle, error, teamEnabled } = useSavedSampleUrls();
  const selection =
    weeklySelections.find((item) => selectionKey(item) === selectedKey) ?? weeklySelections[0]!;
  const seasons = [...new Set(selection.ideas.map((idea) => idea.season))];

  return (
    <section className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-5 border-b border-line pb-6">
        <div>
          <p className="text-[9px] uppercase tracking-[0.2em] text-ink-faint">CAPONE LAB</p>
          <h2 className="mt-1 font-serif text-2xl font-medium tracking-wide sm:text-3xl">
            Haftalık Numune Seçkisi
          </h2>
          <p className="mt-2 max-w-2xl text-[11px] leading-relaxed text-ink-muted">
            Kadın ayakkabısı geliştirme fikirleri · {selection.title} · Araştırma tarihi {selection.catalogDate}
          </p>
        </div>

        {weeklySelections.length > 1 ? (
          <label className="flex items-center gap-2 text-[10px] uppercase tracking-[0.12em] text-ink-muted">
            Seçki
            <select
              value={selectedKey}
              onChange={(event) => setSelectedKey(event.target.value)}
              className="border border-line bg-cream px-3 py-2 text-[11px] normal-case tracking-normal text-ink"
            >
              {weeklySelections.map((item) => (
                <option key={selectionKey(item)} value={selectionKey(item)}>
                  {item.title}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <p className="mb-6 max-w-3xl text-xs leading-relaxed text-ink-muted">
        Hazırlayan: {selection.selectedBy || "Bu eski seçki için kayıt yok"}. Geliştirme önerileridir; numune siparişi anlamına gelmez. Kaydedilen fikirler Kaydettiklerim ekranında görünür. Üye girişiyle kayıtlar hesapla eşitlenir; girişsiz kayıtlar bu cihazda kalır.
      </p>

      <section aria-label="Trend kaynakları" className="mb-8 border border-line bg-white/40 p-4 sm:p-5">
        <h3 className="font-serif text-lg">Trend kaynakları ve seçim yöntemi</h3>
        <p className="mt-1 max-w-3xl text-xs leading-relaxed text-ink-muted">
          Defile detaylarını arama ilgisi ve ürün örnekleriyle karşılaştırıyoruz. Yeni seçkilerde her fikrin kısa gerekçesi, iki ayrı kaynaktan kanıtı ve resmî ürün referansı gösterilir. Aşağıdakiler takip planıdır; listedeki her kaynak bu seçkide kullanılmış sayılmaz.
        </p>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {TREND_SOURCES.map((source) => (
            <li key={source.name} className="border-t border-line pt-2 text-xs">
              <a href={source.url} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-2">{source.name}</a>
              <span className="ml-2 text-[10px] text-ink-faint">{source.rhythm}</span>
              <p className="mt-1 text-ink-muted">{source.use}</p>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-[11px] text-ink-muted">Bazı sayfalarda üyelik veya kullanım sınırı olabilir. Kapalı içeriğe erişim varmış gibi kaynak gösterilmez.</p>
      </section>

      {error && <p role="alert" className="mb-4 text-sm text-red-700">{error}</p>}
      <p className="mb-4 text-xs text-ink-muted">{teamEnabled ? "Üye hesabıyla kayıt açık." : "Girişsiz kullanım: kayıtlar yalnızca bu cihazda."}</p>

      {seasons.map((season) => {
        const ideas = selection.ideas.filter((idea) => idea.season === season);
        return (
          <section key={season} aria-label={season} className="mb-12">
            <div className="mb-4 flex items-baseline justify-between gap-3">
              <h3 className="font-serif text-xl tracking-wide sm:text-2xl">{season}</h3>
              <p className="text-[9px] uppercase tracking-[0.16em] text-ink-faint">
                {ideas.length} fikir
              </p>
            </div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {ideas.map((idea) => (
                <SampleCard key={`${idea.season}-${idea.sourceUrl}`} idea={idea} saved={savedUrls.includes(idea.sourceUrl)} onToggleSaved={() => toggle(idea.sourceUrl)} />
              ))}
            </div>
          </section>
        );
      })}
    </section>
  );
}
