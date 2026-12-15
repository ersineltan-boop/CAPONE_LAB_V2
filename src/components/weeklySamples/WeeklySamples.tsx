import { useState } from "react";
import { weeklySelections, type SampleIdea } from "./selections";

function SampleCard({ idea }: { idea: SampleIdea }) {
  return (
    <article className="overflow-hidden rounded-lg border border-line bg-white">
      <a href={idea.sourceUrl} target="_blank" rel="noopener noreferrer" aria-label={`${idea.brand} resmî ürün sayfası`}>
        <div className="aspect-[4/3] bg-cream">
          <img src={idea.imageUrl} alt={`${idea.brand} ürün görseli`} loading="lazy" className="h-full w-full object-contain" />
        </div>
      </a>
      <div className="space-y-3 p-4">
        <h3 className="font-serif text-xl text-ink">{idea.model}</h3>
        <p className="text-sm leading-relaxed text-ink-muted">{idea.detail}</p>
        <p className="text-sm text-ink"><span className="font-medium">Renk önerisi</span> · {idea.colors.join(" / ")}</p>
        <a href={idea.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-block text-sm font-medium underline underline-offset-4">
          {idea.brand} görsel referansı
        </a>
      </div>
    </article>
  );
}

export default function WeeklySamples() {
  const [selectedDate, setSelectedDate] = useState(weeklySelections[0].date);
  const selection = weeklySelections.find((item) => item.date === selectedDate) ?? weeklySelections[0];

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-serif text-3xl text-ink">Haftalık Numune Seçkisi</h2>
          <p className="mt-2 text-base text-ink-muted">Kadın ayakkabısı geliştirme fikirleri · {selection.title}</p>
        </div>
        {weeklySelections.length > 1 && (
          <label className="flex items-center gap-2 text-sm text-ink">
            Hafta
            <select value={selectedDate} onChange={(event) => setSelectedDate(event.target.value)} className="rounded border border-line bg-white px-3 py-2">
              {weeklySelections.map((item) => <option key={item.date} value={item.date}>{item.title}</option>)}
            </select>
          </label>
        )}
      </div>
      {[...new Set(selection.ideas.map((idea) => idea.season))].map((season) => (
        <section key={season} aria-label={season} className="mb-12">
          <h3 className="mb-4 border-b border-line pb-3 font-serif text-2xl text-ink">{season}</h3>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {selection.ideas.filter((idea) => idea.season === season).map((idea) => <SampleCard key={idea.sourceUrl} idea={idea} />)}
          </div>
        </section>
      ))}
    </div>
  );
}
