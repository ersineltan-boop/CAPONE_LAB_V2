import { useState } from "react";

import ImagePlaceholder from "../radar/ImagePlaceholder";
import { weeklySelections, type SampleIdea } from "./selections";

function SampleCard({ idea }: { idea: SampleIdea }) {
  const [imageFailed, setImageFailed] = useState(false);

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
        <p className="text-[10px] text-ink">
          <span className="font-medium uppercase tracking-[0.12em]">Renkler</span>
          {` · ${idea.colors.join(" / ")}`}
        </p>
        <a
          href={idea.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-block text-[10px] font-medium uppercase tracking-[0.12em] underline underline-offset-4"
        >
          Resmî görsel referansı
        </a>
      </div>
    </article>
  );
}

export default function WeeklySamples() {
  const [selectedDate, setSelectedDate] = useState(weeklySelections[0]!.date);
  const selection =
    weeklySelections.find((item) => item.date === selectedDate) ?? weeklySelections[0]!;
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
            Kadın ayakkabısı geliştirme fikirleri · {selection.title} · Kaynak kataloğu {selection.catalogDate}
          </p>
        </div>

        {weeklySelections.length > 1 ? (
          <label className="flex items-center gap-2 text-[10px] uppercase tracking-[0.12em] text-ink-muted">
            Hafta
            <select
              value={selectedDate}
              onChange={(event) => setSelectedDate(event.target.value)}
              className="border border-line bg-cream px-3 py-2 text-[11px] normal-case tracking-normal text-ink"
            >
              {weeklySelections.map((item) => (
                <option key={item.date} value={item.date}>
                  {item.title}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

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
                <SampleCard key={`${idea.season}-${idea.sourceUrl}`} idea={idea} />
              ))}
            </div>
          </section>
        );
      })}
    </section>
  );
}
