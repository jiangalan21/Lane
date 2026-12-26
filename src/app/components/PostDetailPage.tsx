import { useEffect } from 'react';
import { useParams, useNavigate } from 'react-router';
import { ChevronLeft } from 'lucide-react';
import { entryGradient, useDeleteEntry, useEntry, usePrefetchNearEnd, type MediaView } from '../api/entries';

/**
 * Where each sentence sits on the page's six columns: where it starts, how
 * far it runs, which way it leans and how loud it is. The pattern repeats,
 * so the text keeps a rhythm without being boxed into one column.
 */
const FLOW = [
  { col: 3, span: 4, align: 'left', gap: 18, size: 17, alpha: 0.95 },
  { col: 1, span: 4, align: 'left', gap: 26, size: 15, alpha: 0.82 },
  { col: 2, span: 5, align: 'right', gap: 30, size: 15, alpha: 0.82 },
  { col: 1, span: 5, align: 'left', gap: 34, size: 19, alpha: 0.95 },
  { col: 3, span: 4, align: 'left', gap: 26, size: 15, alpha: 0.82 },
] as const;

/** Sentences, keeping line breaks the writer made as breaks too. */
export function sentences(text: string): string[] {
  return text
    .split(/\n+/)
    .flatMap((para) => para.split(/(?<=[.!?…])\s+/))
    .map((s) => s.trim())
    .filter(Boolean);
}

/** One entry, shown as an exhibit with space around it. */
export default function PostDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { data: full, summary, status, error } = useEntry(id);
  // Until the full entry arrives, draw what the feed already knows.
  const post = full ?? summary;
  const deleteEntry = useDeleteEntry();

  // While you read, quietly load the next page if this entry is near the end.
  const prefetch = usePrefetchNearEnd(id);
  useEffect(() => {
    prefetch();
    // Run once per opened entry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (status === 'pending' && !summary) {
    return <div className="w-5/6 aspect-[4/5] rounded bg-white/5 animate-pulse mt-16" aria-busy="true" />;
  }

  if (!post || (status === 'error' && !full)) {
    return (
      <div className="text-center py-20 flex flex-col items-center gap-4">
        <p className="text-white/60">{error?.message ?? 'This exhibit is gone.'}</p>
        <button onClick={() => navigate('/')} className="glass rounded-full px-6 h-12 text-sm">
          Back to Tonight
        </button>
      </div>
    );
  }

  const created = new Date(post.createdAt);
  const weekday = created.toLocaleDateString('en-US', { weekday: 'long' });
  const monthDay = created.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  const media: MediaView[] = full?.media ?? [];
  const [hero, ...rest] = media;
  const coverThumb = summary?.cover?.thumbUrl ?? null;

  // Every answer's sentences share one running pattern across the page.
  let n = 0;
  const blocks = full
    ? Object.entries(full.answers)
        .filter(([, a]) => a.trim())
        .map(([question, answer]) => ({
          question,
          lines: sentences(answer).map((text) => ({ text, i: n++ })),
        }))
    : null;

  const handleDelete = () => {
    if (!window.confirm('Delete this entry? This cannot be undone.')) return;
    deleteEntry.mutate(post.id, { onSuccess: () => navigate('/') });
  };

  return (
    <article className="grid grid-cols-6 gap-x-2.5 gap-y-5 items-start">
      <button
        onClick={() => navigate(-1)}
        aria-label="Back"
        className="col-span-2 justify-self-start -ml-2 w-11 h-11 flex items-center justify-center text-white/70"
      >
        <ChevronLeft className="w-6 h-6" strokeWidth={1.2} />
      </button>
      <div className="col-start-4 col-span-3 text-right flex flex-col gap-1 pt-2 surface">
        <span className="label">{weekday}</span>
        <span className="label">{monthDay}</span>
      </div>

      {/* The exhibit itself. A fixed 4:5 frame, so nothing moves as it loads. */}
      <div
        className="glow col-span-5 relative aspect-[4/5] rounded overflow-hidden surface"
        style={{ background: entryGradient(post.id) }}
      >
        {hero ? (
          <MediaFrame media={hero} />
        ) : coverThumb ? (
          <img src={coverThumb} alt="" className="absolute inset-0 w-full h-full object-cover" />
        ) : (
          <span className="absolute inset-0 flex items-center justify-center text-6xl opacity-80">{post.mood}</span>
        )}
      </div>

      <h1
        className="col-start-2 col-span-5 -mt-14 relative text-[36px] leading-[1.1] font-extralight [text-shadow:0_2px_24px_rgba(0,0,0,0.6)] surface"
        style={{ animationDelay: '150ms' }}
      >
        {post.title}
      </h1>
      {(hero || coverThumb) && (
        <span className="col-start-6 justify-self-end text-2xl opacity-80 surface" style={{ animationDelay: '200ms' }}>
          {post.mood}
        </span>
      )}

      {blocks === null && (
        <div className="col-span-6 flex flex-col gap-3 mt-4" aria-busy="true">
          <div className="h-4 w-2/3 rounded bg-white/5 animate-pulse" />
          <div className="h-12 ml-[33%] rounded bg-white/5 animate-pulse" />
        </div>
      )}
      {blocks?.length === 0 && (
        <p className="col-start-2 col-span-4 mt-6 text-white/60 text-sm">Nothing written for this one. The picture says it.</p>
      )}
      {blocks?.map((b) => (
        <section key={b.question} className="contents">
          <p
            className="col-span-4 mt-8 text-[15px] leading-relaxed text-white/60 surface"
            style={{ animationDelay: `${300 + (b.lines[0]?.i ?? 0) * 180}ms` }}
          >
            {b.question}
          </p>
          {b.lines.map(({ text, i }) => {
            const f = FLOW[i % FLOW.length];
            return (
              <p
                key={i}
                className="surface leading-[1.65] whitespace-pre-wrap"
                style={{
                  gridColumn: `${f.col} / span ${f.span}`,
                  textAlign: f.align,
                  marginTop: f.gap,
                  fontSize: f.size,
                  color: `rgba(255,255,255,${f.alpha})`,
                  animationDelay: `${450 + i * 180}ms`,
                }}
              >
                {text}
              </p>
            );
          })}
        </section>
      ))}

      {/* Further photos hang lower down, alternating sides. */}
      {rest.map((m, i) => (
        <div
          key={m.id}
          className={`glow relative aspect-[4/5] rounded overflow-hidden mt-8 ${i % 2 ? 'col-start-1 col-span-4' : 'col-start-3 col-span-4'}`}
        >
          <MediaFrame media={m} />
        </div>
      ))}

      <img src="/logo-light.png" alt="" className="col-start-3 col-span-2 justify-self-center w-[18px] h-[18px] opacity-35 mt-10" />
      <div className="col-span-6 flex flex-col items-center gap-2 mt-2">
        <button
          onClick={handleDelete}
          disabled={deleteEntry.isPending}
          className="text-xs tracking-[0.12em] uppercase text-white/45 hover:text-white/80 transition-colors disabled:opacity-40 h-11 px-4"
        >
          {deleteEntry.isPending ? 'Letting go…' : 'Delete entry'}
        </button>
        {deleteEntry.isError && <p className="text-sm text-white/70">Couldn't delete: {deleteEntry.error.message}</p>}
      </div>
    </article>
  );
}

function MediaFrame({ media }: { media: MediaView }) {
  return media.type === 'video' ? (
    <video
      src={media.url}
      poster={media.thumbUrl ?? undefined}
      controls
      playsInline
      preload="metadata"
      className="absolute inset-0 w-full h-full object-cover bg-black"
    />
  ) : (
    <img src={media.url} alt="" decoding="async" className="absolute inset-0 w-full h-full object-cover" />
  );
}
