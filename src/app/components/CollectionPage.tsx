import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { entryGradient, localDay, useEntries, usePrefetchEntry, type EntrySummary } from '../api/entries';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

interface Month {
  key: string;
  name: string;
  year: number;
  month: number;
  count: number;
}

/** Every month from the newest entry back to the oldest loaded one, gaps included. */
function monthsBetween(newest: Date, oldest: Date): Month[] {
  const out: Month[] = [];
  const d = new Date(newest.getFullYear(), newest.getMonth(), 1);
  const stop = new Date(oldest.getFullYear(), oldest.getMonth(), 1);
  while (d >= stop) {
    out.push({
      key: `${d.getFullYear()}-${d.getMonth()}`,
      name: d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
      year: d.getFullYear(),
      month: d.getMonth(),
      count: 0,
    });
    d.setMonth(d.getMonth() - 1);
  }
  return out;
}

/**
 * The whole collection, laid out like a photo library by month. Days with an
 * entry show its picture; tap one to step into it.
 */
export default function CollectionPage() {
  const [tab, setTab] = useState<'all' | 'albums'>('all');
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-[34px] font-extralight tracking-wide leading-tight">Collection</h1>
      <div className="glass relative flex h-11 p-1 rounded-full" role="tablist">
        <span
          aria-hidden="true"
          className="absolute top-1 bottom-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-white/14 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
          style={{ transform: tab === 'albums' ? 'translateX(100%)' : 'none' }}
        />
        {(['all', 'albums'] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`relative flex-1 text-[13px] tracking-[0.06em] transition-colors ${tab === t ? 'text-white' : 'text-white/60'}`}
          >
            {t === 'all' ? 'All days' : 'Albums'}
          </button>
        ))}
      </div>
      {tab === 'all' ? <AllDays /> : <Albums />}
    </div>
  );
}

function AllDays() {
  const navigate = useNavigate();
  const prefetchEntry = usePrefetchEntry();
  const { data, status, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = useEntries();
  const entries = useMemo(() => data?.pages.flatMap((p) => p.entries) ?? [], [data]);

  // Newest entry per day (the list is newest first), plus how many share it.
  const { byDay, months } = useMemo(() => {
    const byDay = new Map<string, { entry: EntrySummary; count: number }>();
    for (const e of entries) {
      const k = localDay(e.createdAt);
      const hit = byDay.get(k);
      if (hit) hit.count++;
      else byDay.set(k, { entry: e, count: 1 });
    }
    if (!entries.length) return { byDay, months: [] as Month[] };
    const months = monthsBetween(new Date(entries[0].createdAt), new Date(entries[entries.length - 1].createdAt));
    for (const e of entries) {
      const d = new Date(e.createdAt);
      const mo = months.find((x) => x.year === d.getFullYear() && x.month === d.getMonth());
      if (mo) mo.count++;
    }
    return { byDay, months };
  }, [entries]);

  if (status === 'pending') return <div className="h-72 rounded-2xl bg-white/5 animate-pulse" aria-busy="true" />;
  if (status === 'error')
    return (
      <div className="text-center flex flex-col items-center gap-4 py-10">
        <p className="text-white/60">Couldn't load your collection. {error.message}</p>
        <button onClick={() => refetch()} className="glass rounded-full px-6 h-12 text-sm">
          Try again
        </button>
      </div>
    );
  if (!entries.length) return <p className="text-white/60 text-sm py-10 text-center">Your exhibits will gather here.</p>;

  return (
    <div className="flex flex-col gap-8">
      {months.map((mo) => {
        const first = new Date(mo.year, mo.month, 1).getDay();
        const days = new Date(mo.year, mo.month + 1, 0).getDate();
        return (
          <section key={mo.key} className="flex flex-col gap-3" aria-label={mo.name}>
            <div className="flex items-baseline justify-between">
              <h2 className="text-lg font-light tracking-wide">{mo.name}</h2>
              <span className="text-xs tracking-[0.1em] text-white/60">
                {mo.count} {mo.count === 1 ? 'exhibit' : 'exhibits'}
              </span>
            </div>
            <div className="grid grid-cols-7 gap-[5px]">
              {WEEKDAYS.map((w, i) => (
                <span key={i} className="text-center text-[10px] tracking-[0.1em] text-white/40 pb-1" aria-hidden="true">
                  {w}
                </span>
              ))}
              {Array.from({ length: first }, (_, i) => (
                <span key={`b${i}`} />
              ))}
              {Array.from({ length: days }, (_, i) => {
                const day = i + 1;
                const k = `${mo.year}-${String(mo.month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                const hit = byDay.get(k);
                if (!hit)
                  return (
                    <span
                      key={k}
                      className="aspect-square rounded-md bg-white/[0.035] flex items-center justify-center text-[11px] text-white/45"
                    >
                      {day}
                    </span>
                  );
                const { entry, count } = hit;
                return (
                  <button
                    key={k}
                    onClick={() => navigate(`/post/${entry.id}`)}
                    onPointerEnter={() => void prefetchEntry(entry.id)}
                    onTouchStart={() => void prefetchEntry(entry.id)}
                    aria-label={`${new Date(entry.createdAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}: ${entry.title}${count > 1 ? `, and ${count - 1} more` : ''}`}
                    className="relative aspect-square rounded-md overflow-hidden shadow-[0_0_18px_rgba(255,255,255,0.10)] transition-transform duration-300 hover:scale-105"
                    style={{ background: entryGradient(entry.id) }}
                  >
                    {entry.cover?.thumbUrl ? (
                      <img src={entry.cover.thumbUrl} alt="" loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover" />
                    ) : (
                      <span className="absolute inset-0 flex items-center justify-center text-base">{entry.mood}</span>
                    )}
                    {count > 1 && (
                      <span className="absolute top-0.5 right-0.5 min-w-4 h-4 px-1 rounded-full bg-black/60 text-[9px] leading-4 text-white/90">
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
      {hasNextPage && (
        <button
          onClick={() => void fetchNextPage()}
          disabled={isFetchingNextPage}
          className="glass self-center rounded-full px-6 h-11 text-sm tracking-wide disabled:opacity-40"
        >
          {isFetchingNextPage ? 'Reaching back…' : 'Show earlier months'}
        </button>
      )}
    </div>
  );
}

function Albums() {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3" aria-hidden="true">
        <div className="aspect-square rounded-xl bg-white/[0.04]" />
        <div className="aspect-square rounded-xl bg-white/[0.04]" />
      </div>
      <p className="text-sm leading-relaxed text-white/60">Albums come later: wings of the museum, like a trip or a season.</p>
    </div>
  );
}
