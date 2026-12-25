import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { AnimatePresence, m } from 'motion/react';
import { entryGradient, timeAgo, useEntries, usePrefetchEntry, type EntrySummary } from '../api/entries';

const EASE = [0.22, 1, 0.36, 1] as const;

/** A shuffled order of ids, so "drift to another" never repeats until it has shown them all. */
function shuffle(ids: string[]) {
  const a = [...ids];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Tonight: one memory at a time, floating in the void. Tap it to step into
 * its exhibit; drift to another when you're ready.
 */
export default function TonightPage() {
  const navigate = useNavigate();
  const prefetchEntry = usePrefetchEntry();
  const { data, status, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = useEntries();
  const entries = useMemo(() => data?.pages.flatMap((p) => p.entries) ?? [], [data]);
  const byId = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);

  // Reach a little further back than the first page, so older memories turn up too.
  useEffect(() => {
    if (data && data.pages.length < 3 && hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [data, hasNextPage, isFetchingNextPage, fetchNextPage]);

  const [order, setOrder] = useState<string[]>([]);
  const [pos, setPos] = useState(0);
  // Newly loaded entries join the end of the shuffle; deleted ones drop out.
  useEffect(() => {
    setOrder((prev) => {
      const kept = prev.filter((id) => byId.has(id));
      const fresh = entries.map((e) => e.id).filter((id) => !kept.includes(id));
      return kept.length === 0 ? shuffle(fresh) : [...kept, ...shuffle(fresh)];
    });
  }, [entries, byId]);

  const current: EntrySummary | undefined = order.length ? byId.get(order[pos % order.length]) : undefined;
  useEffect(() => {
    if (current) void prefetchEntry(current.id);
    // Prefetch once per memory shown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id]);

  const today = new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

  return (
    <div className="flex flex-col min-h-[calc(100svh-11rem)] gap-6">
      <header className="flex items-start justify-between">
        <div className="flex flex-col gap-1.5">
          <span className="label">{today}</span>
          <h1 className="text-[34px] font-extralight tracking-wide leading-tight">Tonight</h1>
        </div>
        <img src="/logo-light.png" alt="Lane" className="w-[26px] h-[26px] opacity-80 mt-1.5" />
      </header>

      <div className="flex-1 flex items-center justify-center">
        {status === 'pending' && <div className="w-[250px] aspect-[4/5] rounded-md bg-white/5 animate-pulse" aria-busy="true" />}

        {status === 'error' && (
          <div className="text-center flex flex-col items-center gap-4">
            <p className="text-white/60">Couldn't reach your memories. {error.message}</p>
            <button onClick={() => refetch()} className="glass rounded-full px-6 h-12 text-sm">
              Try again
            </button>
          </div>
        )}

        {status === 'success' && !current && (
          <div className="text-center flex flex-col items-center gap-3 max-w-[16rem]">
            <p className="text-lg font-extralight">The museum is empty.</p>
            <p className="text-sm text-white/60 leading-relaxed">Write tonight's entry and it becomes the first exhibit.</p>
          </div>
        )}

        <AnimatePresence mode="wait" initial={false}>
          {current && (
            <m.button
              key={current.id}
              onClick={() => navigate(`/post/${current.id}`)}
              aria-label={`Open ${current.title}`}
              initial={{ opacity: 0, y: 16, filter: 'blur(8px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, y: -16, filter: 'blur(8px)' }}
              transition={{ duration: 0.6, ease: EASE }}
              className="flex flex-col items-center gap-5"
            >
              <div
                className="glow relative w-[min(250px,64vw)] aspect-[4/5] rounded-md overflow-hidden"
                style={{ background: entryGradient(current.id) }}
              >
                {current.cover?.thumbUrl ? (
                  <img src={current.cover.thumbUrl} alt="" decoding="async" className="absolute inset-0 w-full h-full object-cover" />
                ) : (
                  <span className="absolute inset-0 flex items-center justify-center text-5xl opacity-80">{current.mood}</span>
                )}
              </div>
              <div className="flex flex-col items-center gap-1.5 text-center px-4">
                <span className="text-xl font-light">{current.title}</span>
                <span className="label">{timeAgo(current.createdAt)}</span>
              </div>
            </m.button>
          )}
        </AnimatePresence>
      </div>

      <div className="flex gap-2.5">
        <button
          onClick={() => setPos((p) => p + 1)}
          disabled={order.length < 2}
          className="glass flex-1 h-[50px] rounded-full text-sm tracking-wide disabled:opacity-40"
        >
          Drift to another
        </button>
        <button
          onClick={() => navigate('/create')}
          className="flex-1 h-[50px] rounded-full bg-white/85 text-[#111214] text-sm font-normal tracking-wide"
        >
          Write tonight
        </button>
      </div>
    </div>
  );
}
