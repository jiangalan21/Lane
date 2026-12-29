import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { m } from 'motion/react';
import LogoMark from './void/LogoMark';
import InstallGuide from './InstallGuide';
import { entryGradient, timeAgo, useEntries, usePrefetchEntry, type EntrySummary } from '../api/entries';

const EASE = [0.22, 1, 0.36, 1] as const;

/** Shuffles ids, so Tonight brings back memories from any time, not just the latest. */
function shuffle(ids: string[]) {
  const a = [...ids];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * The shuffled order lives outside the page, so opening a memory and coming
 * back finds the feed as you left it (App restores the scroll position too).
 * A reload shuffles afresh.
 */
let savedOrder: string[] = [];

/**
 * Tonight: your memories drift past one after another, in a shuffled order,
 * like a conveyor belt through the museum. Scroll to keep going; tap one to
 * step into its exhibit.
 */
export default function TonightPage() {
  const { data, status, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = useEntries();
  const entries = useMemo(() => data?.pages.flatMap((p) => p.entries) ?? [], [data]);
  const byId = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);

  const [order, setOrder] = useState<string[]>(savedOrder);
  // Newly loaded entries join the end of the shuffle; deleted ones drop out.
  useEffect(() => {
    setOrder((prev) => {
      const kept = prev.filter((id) => byId.has(id));
      const fresh = entries.map((e) => e.id).filter((id) => !kept.includes(id));
      const next = [...kept, ...shuffle(fresh)];
      savedOrder = next;
      return next;
    });
  }, [entries, byId]);

  // Near the bottom, load the next page of older memories.
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasNextPage) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting && !isFetchingNextPage) void fetchNextPage();
      },
      { rootMargin: '0px 0px 1200px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const feed = order.map((id) => byId.get(id)).filter((e): e is EntrySummary => !!e);
  const today = new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

  return (
    <div className="flex flex-col gap-8">
      <header className="flex items-start justify-between">
        <div className="flex flex-col gap-1.5">
          <span className="label">{today}</span>
          <h1 className="text-[34px] font-extralight tracking-wide leading-tight">Tonight</h1>
        </div>
        <img src="/logo-light.png" alt="Lane" className="w-[26px] h-[26px] opacity-80 mt-1.5" />
      </header>

      <InstallGuide dismissible />

      {status === 'pending' && (
        <div className="self-center w-[min(320px,80vw)] aspect-[4/5] rounded-md bg-white/5 animate-pulse" aria-busy="true" />
      )}

      {status === 'error' && (
        <div className="text-center flex flex-col items-center gap-4 py-16">
          <p className="text-white/60">Couldn't reach your memories. {error.message}</p>
          <button onClick={() => refetch()} className="glass rounded-full px-6 h-12 text-sm">
            Try again
          </button>
        </div>
      )}

      {status === 'success' && feed.length === 0 && (
        <div className="self-center text-center flex flex-col items-center gap-3 max-w-[16rem] py-24">
          <p className="text-lg font-extralight">The museum is empty.</p>
          <p className="text-sm text-white/60 leading-relaxed">Tap + to write tonight's entry, and it becomes the first exhibit.</p>
        </div>
      )}

      {feed.length > 0 && (
        <ol className="flex flex-col items-center gap-16" aria-label="Memories">
          {feed.map((entry) => (
            <li key={entry.id}>
              <Exhibit entry={entry} />
            </li>
          ))}
        </ol>
      )}

      <div ref={sentinel} aria-hidden="true" />
      {isFetchingNextPage && <p className="label text-center">Finding older memories</p>}
      {status === 'success' && feed.length > 1 && !hasNextPage && (
        <p className="label text-center py-6">That's every memory. Write tonight's with +</p>
      )}
    </div>
  );
}

/** One memory on the belt. It surfaces as it scrolls into view. */
function Exhibit({ entry }: { entry: EntrySummary }) {
  const navigate = useNavigate();
  const prefetchEntry = usePrefetchEntry();
  return (
    <m.button
      initial={{ opacity: 0, y: 28, filter: 'blur(6px)' }}
      whileInView={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
      viewport={{ once: true, amount: 0.25 }}
      transition={{ duration: 0.7, ease: EASE }}
      // Looked at long enough to be worth opening: load the full entry ahead of the tap.
      onViewportEnter={() => void prefetchEntry(entry.id)}
      onClick={() => navigate(`/post/${entry.id}`)}
      aria-label={`Open ${entry.title}`}
      className="flex flex-col items-center gap-4 select-none"
    >
      <div
        className="glow relative w-[min(320px,80vw)] aspect-[4/5] rounded-md overflow-hidden"
        style={{ background: entryGradient(entry.id) }}
      >
        {entry.cover?.thumbUrl ? (
          <img
            src={entry.cover.thumbUrl}
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <LogoMark size={48} />
        )}
      </div>
      <div className="flex flex-col items-center gap-1.5 text-center px-4">
        <span className="text-xl font-light">{entry.title}</span>
        <span className="label">
          {entry.mood ? `${entry.mood} · ` : ''}
          {timeAgo(entry.createdAt)}
        </span>
      </div>
    </m.button>
  );
}
