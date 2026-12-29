import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { m } from 'motion/react';
import LogoMark from './void/LogoMark';
import InstallGuide from './InstallGuide';
import { entryGradient, timeAgo, useEntries, usePrefetchEntry, type EntrySummary } from '../api/entries';

const EASE = [0.22, 1, 0.36, 1] as const;

/** A shuffled copy, so the feed turns up old memories in a different order each visit. */
function shuffle(ids: string[]) {
  const a = [...ids];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Tonight: your memories on a slow conveyor, scrolling up out of the void.
 * Scroll down for more; older ones load as you near the bottom. Tap one to
 * step into its exhibit. Swiping sideways moves between tabs.
 */
export default function TonightPage() {
  const { data, status, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = useEntries();
  const entries = useMemo(() => data?.pages.flatMap((p) => p.entries) ?? [], [data]);
  const byId = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);

  // Each newly loaded page is shuffled onto the end, so what you've already
  // scrolled past stays put; deleted entries drop out.
  const [order, setOrder] = useState<string[]>([]);
  useEffect(() => {
    setOrder((prev) => {
      const kept = prev.filter((id) => byId.has(id));
      const fresh = entries.map((e) => e.id).filter((id) => !kept.includes(id));
      return [...kept, ...shuffle(fresh)];
    });
  }, [entries, byId]);
  const feed = order.map((id) => byId.get(id)).filter((e): e is EntrySummary => !!e);

  // Load the next page when the end of the feed comes near.
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = end.current;
    if (!el || !hasNextPage) return;
    const io = new IntersectionObserver(
      ([hit]) => {
        if (hit.isIntersecting && !isFetchingNextPage) void fetchNextPage();
      },
      { rootMargin: '600px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, feed.length]);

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
        <div className="flex flex-col items-center gap-12" aria-busy="true">
          <div className="w-full max-w-[340px] aspect-[4/5] rounded-md bg-white/5 animate-pulse" />
          <div className="w-full max-w-[340px] aspect-[4/5] rounded-md bg-white/5 animate-pulse" />
        </div>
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
        <div className="text-center flex flex-col items-center gap-3 max-w-[16rem] mx-auto py-24">
          <p className="text-lg font-extralight">The museum is empty.</p>
          <p className="text-sm text-white/60 leading-relaxed">Tap + to write tonight's entry, and it becomes the first exhibit.</p>
        </div>
      )}

      {feed.length > 0 && (
        <ol className="flex flex-col items-center gap-14">
          {feed.map((entry) => (
            <li key={entry.id} className="w-full max-w-[340px]">
              <FeedCard entry={entry} />
            </li>
          ))}
        </ol>
      )}

      <div ref={end} className="h-10 flex items-center justify-center">
        {isFetchingNextPage && <span className="label">Finding older memories</span>}
        {status === 'success' && !hasNextPage && feed.length > 1 && (
          <img src="/logo-light.png" alt="" className="w-[18px] h-[18px] opacity-35" />
        )}
      </div>
    </div>
  );
}

/** One memory in the feed: its photo (or a patch of light), title, mood and when. */
function FeedCard({ entry }: { entry: EntrySummary }) {
  const navigate = useNavigate();
  const prefetchEntry = usePrefetchEntry();
  return (
    <m.button
      initial={{ opacity: 0, y: 28, filter: 'blur(6px)' }}
      whileInView={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
      viewport={{ once: true, margin: '0px 0px -8% 0px' }}
      transition={{ duration: 0.7, ease: EASE }}
      // Start loading the exhibit the moment a finger lands on it.
      onPointerDown={() => void prefetchEntry(entry.id)}
      onClick={() => navigate(`/post/${entry.id}`)}
      aria-label={`Open ${entry.title}`}
      className="w-full flex flex-col items-center gap-4 text-center"
    >
      <div className="glow relative w-full aspect-[4/5] rounded-md overflow-hidden" style={{ background: entryGradient(entry.id) }}>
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
          <LogoMark size={44} />
        )}
      </div>
      <div className="flex flex-col items-center gap-1.5 px-4">
        <span className="text-xl font-light">{entry.title}</span>
        <span className="label">
          {entry.mood ? `${entry.mood} · ` : ''}
          {timeAgo(entry.createdAt)}
        </span>
      </div>
    </m.button>
  );
}
