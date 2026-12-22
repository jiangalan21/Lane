import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router';
import { ArrowLeft, Heart, Trash2 } from 'lucide-react';
import { entryGradient, formatDate, useDeleteEntry, useEntry, usePrefetchNearEnd } from '../api/entries';

export default function PostDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { data: full, summary, status, error } = useEntry(id);
  // Until the full entry arrives, draw what the feed already knows.
  const post = full ?? summary;
  const deleteEntry = useDeleteEntry();
  // Not stored yet: favorites need a field on the entry (later).
  const [isFavorite, setIsFavorite] = useState(false);

  // While you read, quietly load the next page if this entry is near the end.
  const prefetch = usePrefetchNearEnd(id);
  useEffect(() => {
    prefetch();
    // Run once per opened entry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (status === 'pending' && !summary) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-8">
        <div className="bg-white/5 rounded-lg h-96 animate-pulse" aria-busy="true" />
      </div>
    );
  }

  if (!post || (status === 'error' && !full)) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-8 text-center">
        <p className="text-white/60">{error?.message ?? 'Entry not found'}</p>
        <button onClick={() => navigate('/')} className="mt-4 text-[#4a6fa5] hover:underline">
          Go back home
        </button>
      </div>
    );
  }

  const date = formatDate(post.createdAt);
  const answers = full ? Object.entries(full.answers) : null;

  const handleDelete = () => {
    if (!window.confirm('Delete this entry? This cannot be undone.')) return;
    deleteEntry.mutate(post.id, { onSuccess: () => navigate('/') });
  };

  return (
    <div className="max-w-4xl mx-auto px-4 py-8">
      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <button
          onClick={() => navigate(-1)}
          className="p-2 hover:bg-white/5 rounded-lg transition-colors"
          aria-label="Back"
        >
          <ArrowLeft className="w-6 h-6" />
        </button>

        <button
          onClick={() => setIsFavorite(!isFavorite)}
          className="bg-[#222] shadow-[4px_4px_4px_0px_rgba(255,255,255,0.25)] px-6 py-3 rounded-lg flex items-center gap-2 hover:bg-[#2a2a2a] transition-colors"
        >
          <Heart className={`w-5 h-5 ${isFavorite ? 'fill-current text-red-400' : ''}`} />
          <span className="text-sm">favorite</span>
        </button>
      </div>

      {/* Date */}
      <div className="text-center mb-8">
        <p className="text-2xl font-medium">[ {date} ]</p>
      </div>

      {/* Main Content Card */}
      <div className="bg-[#222] shadow-[4px_4px_4px_0px_rgba(255,255,255,0.25)] rounded-lg p-8 mb-8 max-w-2xl mx-auto">
        <div className="text-center mb-8">
          <div className="flex items-center justify-center gap-4 mb-4">
            <span className="text-5xl">{post.mood}</span>
            <h1 className="text-3xl font-semibold">[ {post.title} ]</h1>
          </div>
        </div>

        {/* Photos and videos. Each sits in a fixed 4:5 frame, so nothing
            jumps while they load. Entries without media keep their gradient. */}
        <div className="space-y-4 max-w-md mx-auto mb-8">
          {full && full.media.length > 0 ? (
            full.media.map((m) => (
              <div key={m.id} className="rounded-lg aspect-[4/5] overflow-hidden bg-black border border-white/10">
                {m.type === 'video' ? (
                  <video
                    src={m.url}
                    poster={m.thumbUrl ?? undefined}
                    controls
                    playsInline
                    preload="metadata"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <img src={m.url} alt="" decoding="async" className="w-full h-full object-contain" />
                )}
              </div>
            ))
          ) : full || !summary?.mediaCount ? (
            <div
              className="rounded-lg aspect-[3/4] border border-white/10"
              style={{ background: entryGradient(post.id) }}
            />
          ) : (
            Array.from({ length: summary.mediaCount }, (_, i) => (
              <div key={i} className="rounded-lg aspect-[4/5] bg-white/5 animate-pulse" />
            ))
          )}
        </div>

        <div className="space-y-6">
          {answers === null && (
            <div className="space-y-3" aria-busy="true">
              <div className="h-5 w-2/3 rounded bg-white/5 animate-pulse" />
              <div className="h-16 rounded bg-white/5 animate-pulse" />
            </div>
          )}
          {answers?.length === 0 && <p className="text-center text-white/40">No reflections for this entry.</p>}
          {answers?.map(([question, answer]) => (
            <div key={question} className="border-l-2 border-[#4a6fa5] pl-4">
              <p className="text-lg font-semibold mb-2 text-[#4a6fa5]">[ {question} ]</p>
              <p className="text-white/80 leading-relaxed whitespace-pre-wrap">{answer}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Metadata Footer */}
      <div className="text-center text-sm text-white/40 space-y-3">
        <p>Created on {date}</p>
        <button
          onClick={handleDelete}
          disabled={deleteEntry.isPending}
          className="inline-flex items-center gap-2 text-white/40 hover:text-red-400 transition-colors disabled:opacity-40"
        >
          <Trash2 className="w-4 h-4" />
          {deleteEntry.isPending ? 'Deleting…' : 'Delete entry'}
        </button>
        {deleteEntry.isError && <p className="text-red-400">Couldn't delete: {deleteEntry.error.message}</p>}
      </div>
    </div>
  );
}
