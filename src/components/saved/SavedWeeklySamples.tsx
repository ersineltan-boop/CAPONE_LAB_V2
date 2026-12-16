import { useSavedSampleUrls } from "../weeklySamples/sampleSaves";
import { weeklySelections } from "../weeklySamples/selections";

export default function SavedWeeklySamples() {
  const { urls, toggle, error, teamEnabled } = useSavedSampleUrls();
  const saved = weeklySelections.flatMap((week) =>
    week.ideas.filter((idea) => urls.includes(idea.sourceUrl)).map((idea) => ({ week, idea })),
  );

  if (saved.length === 0) return null;

  return (
    <section aria-label="Kaydedilen numune fikirleri" className="space-y-3 border-b border-line pb-6">
      <div>
        <h3 className="font-serif text-xl">Kaydedilen numune fikirleri · {saved.length}</h3>
        <p className="text-xs text-ink-muted">{teamEnabled ? "Bu fikirler üye hesabınla eşitlenir." : "Bu fikirler yalnızca bu cihazda saklanır."}</p>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {saved.map(({ week, idea }) => (
          <article key={idea.sourceUrl} className="min-w-0 border border-line bg-cream/40 p-2">
            <a href={idea.sourceUrl} target="_blank" rel="noopener noreferrer">
              <div className="aspect-[5/4] bg-cream">
                <img src={idea.imageUrl} alt={idea.model} loading="lazy" className="h-full w-full object-contain" />
              </div>
              <p className="mt-2 text-[9px] text-ink-muted">{week.title} · {idea.brand}</p>
              <h4 className="font-serif text-sm text-ink">{idea.model}</h4>
            </a>
            <button type="button" onClick={() => toggle(idea.sourceUrl)}
              className="touch-target mt-2 border border-line px-2 py-1 text-xs hover:border-ink">
              Kaydı kaldır
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}
