import { useEffect, useState } from "react";

import { loadVisualShard } from "../../catalog/catalogClient";
import type { VisualMappedCategoryId } from "../../visual/basicCategories";
import type { VisualCard } from "../../visual/types";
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

const RELATED: { match: RegExp; category: VisualMappedCategoryId; terms: string[] }[] = [
  { match: /bağcıklı düz/i, category: "babet", terms: ["lace", "flat", "derby"] },
  { match: /mary jane/i, category: "babet", terms: ["mary", "mesh", "strap"] },
  { match: /loafer/i, category: "loafer", terms: ["loafer", "mule", "soft"] },
  { match: /pump|kısa topuklu/i, category: "topuklu", terms: ["pump", "kitten", "vamp"] },
  { match: /parmak arası/i, category: "sandal", terms: ["thong", "flip", "toe"] },
  { match: /çiçekli/i, category: "sandal", terms: ["flower", "floral", "sandal"] },
  { match: /dolgu topuklu mule/i, category: "sandal", terms: ["wedge", "mule"] },
  { match: /clog/i, category: "sandal", terms: ["clog", "sandal"] },
  { match: /tekne/i, category: "loafer", terms: ["boat", "deck", "moccasin"] },
  { match: /kapalı topuklu/i, category: "topuklu", terms: ["glove", "pump"] },
  { match: /sneaker/i, category: "sneaker", terms: ["lace", "cutout", "open"] },
  { match: /babet/i, category: "babet", terms: ["bow", "ballet", "ballerina"] },
  { match: /bot/i, category: "bot-cizme", terms: ["zip", "ankle"] },
  { match: /balıkçı/i, category: "sandal", terms: ["fisherman", "cage"] },
  { match: /rafya/i, category: "sandal", terms: ["raffia", "wedge"] },
  { match: /pencereli/i, category: "sandal", terms: ["cutout", "stitch"] },
  { match: /terlik/i, category: "sandal", terms: ["knot", "slide"] },
  { match: /sandalet/i, category: "sandal", terms: ["buckle", "sport"] },
];

function RelatedModels({ idea }: { idea: SampleIdea }) {
  const [cards, setCards] = useState<VisualCard[] | null>(null);
  const [error, setError] = useState(false);
  const rule = RELATED.find((entry) => entry.match.test(idea.model));

  useEffect(() => {
    if (!rule) return;
    let active = true;
    loadVisualShard(rule.category).then((shard) => {
      if (!active) return;
      const matches = shard.cards
        .filter((card) => card.sourceUrl && card.mainImage && card.sourceUrl !== idea.sourceUrl)
        .map((card) => ({
          card,
          score: rule.terms.reduce((score, term) =>
            score + (card.productName.toLowerCase().includes(term) ? 1 : 0), 0),
        }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score || a.card.productName.localeCompare(b.card.productName))
        .slice(0, 3)
        .map((entry) => entry.card);
      setCards(matches);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [idea.sourceUrl, rule]);

  if (!rule) return <p className="text-xs text-ink-muted">Bu model için katalog eşleşmesi henüz yok.</p>;
  if (error) return <p className="text-xs text-ink-muted">Benzer modeller yüklenemedi.</p>;
  if (!cards) return <p className="text-xs text-ink-muted">Benzer modeller yükleniyor…</p>;
  if (cards.length === 0) return <p className="text-xs text-ink-muted">Katalogda eşleşen model bulunamadı.</p>;

  return (
    <div className="space-y-2 border-t border-line pt-3">
      <p className="text-[10px] font-medium uppercase tracking-[0.12em]">Benzer modeller · aynı tür ve yapım detayı</p>
      <div className="grid grid-cols-3 gap-2">
        {cards.map((card) => (
          <a key={card.modelFamilyId} href={card.sourceUrl!} target="_blank" rel="noopener noreferrer" className="min-w-0">
            <div className="aspect-square bg-cream">
              <img src={card.mainImage!} alt="" loading="lazy" className="h-full w-full object-contain" />
            </div>
            <span className="mt-1 block truncate text-[9px] text-ink-muted" title={card.productName}>
              {card.brand} · {card.productName}
            </span>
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
  const [showRelated, setShowRelated] = useState(false);

  return (
    <article className="group overflow-hidden border border-line bg-white/40 transition-colors hover:border-ink">
      <a
        href={idea.sourceUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${idea.brand} resmî ürün sayfası`}
        className="block"
      >
        <div className="relative aspect-[5/4] overflow-hidden bg-cream">
          {imageFailed ? (
            <ImagePlaceholder alt={idea.brand} label="Görsel açılamadı" />
          ) : (
            <img
              src={idea.imageUrl}
              alt={`${idea.brand} ürün görseli`}
              loading="lazy"
              decoding="async"
              onError={() => setImageFailed(true)}
              className="h-full w-full object-contain object-center transition-transform duration-300 group-hover:scale-[1.02]"
            />
          )}
          {idea.priority ? (
            <span className="absolute left-3 top-3 bg-ink px-2 py-1 text-[9px] uppercase tracking-[0.16em] text-cream">
              Öncelik {idea.priority}
            </span>
          ) : null}
        </div>
      </a>

      <div className="space-y-3 p-4">
        <div>
          <p className="text-[9px] uppercase tracking-[0.16em] text-ink-faint">{idea.brand}</p>
          <h3 className="mt-1 font-serif text-xl tracking-wide text-ink">{idea.model}</h3>
        </div>
        <p className="text-[11px] leading-relaxed text-ink-muted">{idea.detail}</p>
        <div className="border-l-2 border-line pl-3 text-[11px] leading-relaxed text-ink-muted">
          <p className="font-medium text-ink">Neden seçildi?</p>
          <p>{idea.reason || "Bu eski seçki için gerekçe kaydı bulunmuyor."}</p>
          {idea.evidence && idea.evidence.length > 0 ? (
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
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
          <button type="button" aria-expanded={showRelated} onClick={() => setShowRelated(!showRelated)}
            className="touch-target border border-line px-3 py-2 text-xs hover:border-ink">
            {showRelated ? "Benzerleri kapat" : "Benzer modeller"}
          </button>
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
            Kadın ayakkabısı geliştirme fikirleri · Görüntülenen seçki: {selection.title} · {selection.edition ? "Araştırma tarihi" : "Kaynak kataloğu"} {selection.catalogDate}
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
        Hazırlayan: {selection.selectedBy || "Bu eski seçki için kayıt yok"}. Geliştirme önerileridir; öncelikler numune siparişi anlamına gelmez. Kaydedilen fikirler Kaydettiklerim ekranında görünür. Üye girişiyle kayıtlar hesapla eşitlenir; girişsiz kayıtlar bu cihazda kalır.
      </p>

      <section aria-label="Trend kaynakları" className="mb-8 border border-line bg-white/40 p-4 sm:p-5">
        <h3 className="font-serif text-lg">Trend kaynakları ve seçim yöntemi</h3>
        <p className="mt-1 max-w-3xl text-xs leading-relaxed text-ink-muted">
          Defile detaylarını arama ilgisi ve ürün örnekleriyle karşılaştırıyoruz. Yeni seçkilerde her fikrin kısa gerekçesi, iki ayrı kaynaktan kanıtı ve resmî ürün referansı gösterilir. Aşağıdakiler takip planıdır; listedeki her kaynak bu eski seçkide kullanılmış sayılmaz.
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
