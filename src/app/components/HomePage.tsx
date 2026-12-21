import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { Images, Play } from 'lucide-react';
import { entryGradient, PREFETCH_DISTANCE, useEntries, usePrefetchEntry } from '../api/entries';

export default function HomePage() {
  const navigate = useNavigate();
  const { data, status, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = useEntries();
  const entries = data?.pages.flatMap((p) => p.entries) ?? [];
  const prefetchEntry = usePrefetchEntry();

  // Prefetch: watch the card PREFETCH_DISTANCE from the end. When it nears
  // the screen, load the next page, so it has landed before you reach the end.
  const triggerIndex = Math.max(0, entries.length - PREFETCH_DISTANCE);
  const triggerRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = triggerRef.current;
    if (!el || !hasNextPage) return;
    const observer = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting && !isFetchingNextPage) void fetchNextPage();
      },
      { rootMargin: '0px 0px 100% 0px' }, // one screen of extra lead time
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [triggerIndex, hasNextPage, isFetchingNextPage, fetchNextPage]);

  if (status === 'pending') {
    return (
      <div className="relative max-w-4xl mx-auto px-4 py-4 space-y-4" aria-busy="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="w-full aspect-square rounded-lg bg-white/5 animate-pulse" />
        ))}
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="text-center py-20 px-4">
        <p className="text-white/60 mb-4">Couldn't load your entries. {error.message}</p>
        <button
          onClick={() => refetch()}
          className="bg-[#4a6fa5] text-white px-6 py-3 rounded-full hover:bg-[#3d5a80] transition-colors"
        >
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="relative max-w-4xl mx-auto px-4 py-4">
      {/* Film reel */}
      <div className="space-y-4">
        {entries.map((entry, i) => (
          <div
            key={entry.id}
            ref={i === triggerIndex ? triggerRef : undefined}
            onClick={() => navigate(`/post/${entry.id}`)}
            // Start loading the full entry as soon as you reach for it.
            onPointerEnter={() => void prefetchEntry(entry.id)}
            onTouchStart={() => void prefetchEntry(entry.id)}
            className="relative w-full aspect-square rounded-lg cursor-pointer overflow-hidden transform transition-all duration-300 hover:scale-[1.02]"
            style={{ background: entryGradient(entry.id) }}
          >
            {entry.cover?.thumbUrl && (
              // The card is a fixed square, so the photo arriving never shifts the feed.
              <img
                src={entry.cover.thumbUrl}
                alt=""
                loading="lazy"
                decoding="async"
                className="absolute inset-0 w-full h-full object-cover"
              />
            )}
            {(entry.cover?.type === 'video' || entry.mediaCount > 1) && (
              <div className="absolute top-3 right-3 flex gap-2">
                {entry.cover?.type === 'video' && (
                  <span className="bg-black/50 rounded-full p-2" aria-label="Video">
                    <Play className="w-4 h-4 fill-current" />
                  </span>
                )}
                {entry.mediaCount > 1 && (
                  <span className="bg-black/50 rounded-full px-3 py-1.5 text-sm flex items-center gap-1.5">
                    <Images className="w-4 h-4" />
                    {entry.mediaCount}
                  </span>
                )}
              </div>
            )}
            <div className="absolute inset-x-0 bottom-0 p-5 bg-gradient-to-t from-black/60 to-transparent">
              <p className="text-3xl mb-1">{entry.mood}</p>
              <p className="text-lg font-semibold truncate">{entry.title}</p>
            </div>
          </div>
        ))}

        {/* Fixed-size placeholder while the next page loads, so nothing shifts */}
        {isFetchingNextPage && <div className="w-full aspect-square rounded-lg bg-white/5 animate-pulse" />}
      </div>

      {entries.length === 0 && (
        <div className="text-center py-20">
          <p className="text-white/40 mb-4">No moments yet</p>
          <button
            onClick={() => navigate('/create')}
            className="bg-[#4a6fa5] text-white px-6 py-3 rounded-full hover:bg-[#3d5a80] transition-colors"
          >
            Capture your first moment
          </button>
        </div>
      )}
    </div>
  );
}
