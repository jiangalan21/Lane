import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { AnimatePresence, m, type PanInfo } from 'motion/react';
import LogoMark from './void/LogoMark';
import InstallGuide from './InstallGuide';
import { entryGradient, timeAgo, useEntries, usePrefetchEntry, type EntrySummary } from '../api/entries';

const EASE = [0.22, 1, 0.36, 1] as const;
/** How far (px) or how fast (px/s) a swipe has to go to drift. */
const SWIPE_DISTANCE = 70;
const SWIPE_SPEED = 450;

// The memory leaves the way you pushed it, and the next one comes in from the other side.
const card = {
  enter: (dir: number) => ({ opacity: 0, x: dir * 60, filter: 'blur(8px)' }),
  shown: { opacity: 1, x: 0, filter: 'blur(0px)' },
  leave: (dir: number) => ({ opacity: 0, x: dir * -60, filter: 'blur(8px)' }),
};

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
 * its exhibit; swipe it aside to drift to another.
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
  // 1 = drifting forward (swiped left), -1 = back (swiped right).
  const [dir, setDir] = useState(1);
  // A swipe ends with a pointer-up over the card; don't let it count as a tap.
  const swiped = useRef(false);
  const canDrift = order.length > 1;
  const drift = (d: number) => {
    if (!canDrift) return;
    setDir(d);
    setPos((p) => (p + d + order.length) % order.length);
  };
  const onDragEnd = (_: unknown, info: PanInfo) => {
    const { x } = info.offset;
    const v = info.velocity.x;
    if (x < -SWIPE_DISTANCE || v < -SWIPE_SPEED) drift(1);
    else if (x > SWIPE_DISTANCE || v > SWIPE_SPEED) drift(-1);
  };

  // Arrow keys drift too, for a keyboard or a computer.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea')) return;
      if (e.key === 'ArrowRight') drift(1);
      if (e.key === 'ArrowLeft') drift(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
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

      <InstallGuide dismissible />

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
            <p className="text-sm text-white/60 leading-relaxed">Tap + to write tonight's entry, and it becomes the first exhibit.</p>
          </div>
        )}

        <AnimatePresence mode="wait" initial={false} custom={dir}>
          {current && (
            <m.button
              key={current.id}
              custom={dir}
              variants={card}
              initial="enter"
              animate="shown"
              exit="leave"
              transition={{ duration: 0.5, ease: EASE }}
              drag={canDrift ? 'x' : false}
              dragSnapToOrigin
              dragElastic={0.5}
              onDragStart={() => {
                swiped.current = true;
              }}
              onDragEnd={onDragEnd}
              onPointerDown={() => {
                swiped.current = false;
              }}
              onClick={() => {
                if (!swiped.current) navigate(`/post/${current.id}`);
              }}
              aria-label={`Open ${current.title}`}
              className="flex flex-col items-center gap-5 touch-pan-y select-none"
            >
              <div
                className="glow relative w-[min(250px,64vw)] aspect-[4/5] rounded-md overflow-hidden pointer-events-none"
                style={{ background: entryGradient(current.id) }}
              >
                {current.cover?.thumbUrl ? (
                  <img src={current.cover.thumbUrl} alt="" decoding="async" draggable={false} className="absolute inset-0 w-full h-full object-cover" />
                ) : (
                  <LogoMark size={44} />
                )}
              </div>
              <div className="flex flex-col items-center gap-1.5 text-center px-4">
                <span className="text-xl font-light">{current.title}</span>
                <span className="label">
                  {current.mood ? `${current.mood} · ` : ''}
                  {timeAgo(current.createdAt)}
                </span>
              </div>
            </m.button>
          )}
        </AnimatePresence>
      </div>

      {/* A quiet hint instead of buttons: swipe, or tap + below to write. */}
      <p className="label text-center h-4" aria-hidden={!canDrift}>
        {canDrift ? 'Swipe to drift' : ''}
      </p>
    </div>
  );
}
