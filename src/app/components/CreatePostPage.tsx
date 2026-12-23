import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { ArrowLeft, Image as ImageIcon, X } from 'lucide-react';
import svgPaths from "../../imports/WriteCaption/svg-5zb1nmlhe8";
import { useCreateEntry } from '../api/entries';
import { CONTENT_TYPES, MAX_MEDIA, checkFile, contentTypeOf, uploadMedia, type MediaInput } from '../api/media';

interface Picked {
  key: string;
  file: File;
  preview: string;
  isVideo: boolean;
}

const prompts = [
  "What made you smile today?",
  "What surprised you?",
  "What are you grateful for?",
  "What did you notice for the first time?",
  "Who made your day better?",
  "What small moment do you want to remember?"
];

export default function CreatePostPage() {
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [mood, setMood] = useState('');
  const [answers, setAnswers] = useState<{ [key: string]: string }>({});
  // Opened from a notification? Its question comes first.
  const [searchParams] = useSearchParams();
  const fromNotification = searchParams.get('prompt')?.trim().slice(0, 300) || null;
  const [selectedPrompts] = useState(() => {
    // Randomly select 3 prompts
    const shuffled = [...prompts].filter((p) => p !== fromNotification).sort(() => 0.5 - Math.random());
    return fromNotification ? [fromNotification, ...shuffled.slice(0, 2)] : shuffled.slice(0, 3);
  });

  const createEntry = useCreateEntry();
  const fileInput = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<Picked[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [upload, setUpload] = useState<{ index: number; progress: number } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  // Files already sent to S3, so a retry after a failed save doesn't re-upload.
  const uploaded = useRef(new Map<string, MediaInput>());

  // Free the preview URLs when files are removed or the page closes.
  const pickedRef = useRef(picked);
  pickedRef.current = picked;
  useEffect(() => () => pickedRef.current.forEach((p) => URL.revokeObjectURL(p.preview)), []);

  const addFiles = (files: FileList | null) => {
    if (!files) return;
    const room = MAX_MEDIA - picked.length;
    const errors: string[] = [];
    const next: Picked[] = [];
    for (const file of Array.from(files)) {
      const problem = checkFile(file);
      if (problem) errors.push(problem);
      else if (next.length >= room) errors.push(`You can add up to ${MAX_MEDIA} photos or videos`);
      else
        next.push({
          key: `${file.name}-${file.size}-${file.lastModified}`,
          file,
          preview: URL.createObjectURL(file),
          isVideo: CONTENT_TYPES[contentTypeOf(file)] === 'video',
        });
    }
    setPicked([...picked, ...next]);
    setFileError(errors[0] ?? null);
  };

  const removeFile = (key: string) => {
    const p = picked.find((x) => x.key === key);
    if (p) URL.revokeObjectURL(p.preview);
    uploaded.current.delete(key);
    setPicked(picked.filter((x) => x.key !== key));
  };

  const handleSubmit = async () => {
    setUploadError(null);
    const media: MediaInput[] = [];
    try {
      // One at a time, so a phone on a weak connection isn't splitting its
      // bandwidth across several big files.
      for (const [index, p] of picked.entries()) {
        let done = uploaded.current.get(p.key);
        if (!done) {
          setUpload({ index, progress: 0 });
          done = await uploadMedia(p.file, (progress) => setUpload({ index, progress }));
          uploaded.current.set(p.key, done);
        }
        media.push(done);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed');
      return;
    } finally {
      setUpload(null);
    }
    createEntry.mutate({ title, mood, answers, media }, { onSuccess: () => navigate('/') });
  };

  const busy = upload !== null || createEntry.isPending;
  const buttonLabel = upload
    ? `Uploading ${upload.index + 1} of ${picked.length}… ${Math.round(upload.progress * 100)}%`
    : createEntry.isPending
      ? 'Saving…'
      : 'Save Entry';

  return (
    <div className="max-w-4xl mx-auto px-4 py-8">
      {/* Header with back arrow */}
      <div className="flex items-center gap-4 mb-8">
        <button
          onClick={() => navigate('/')}
          className="p-2 hover:bg-white/5 rounded-lg transition-colors"
        >
          <ArrowLeft className="w-6 h-6" />
        </button>
        <h1 className="text-3xl font-bold">New Entry</h1>
      </div>

      {/* Menu Icon - matches Figma design */}
      <div className="fixed top-16 right-4 z-40">
        <div className="bg-[#222] shadow-[4px_4px_4px_0px_rgba(255,255,255,0.25)] w-12 h-12 rounded flex items-center justify-center">
          <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24">
            <line stroke="white" strokeWidth="2" x1="6" x2="18" y1="7" y2="7" />
            <line stroke="white" strokeWidth="2" x1="6" x2="18" y1="12" y2="12" />
            <line stroke="white" strokeWidth="2" x1="6" x2="18" y1="17" y2="17" />
          </svg>
        </div>
      </div>

      {/* Arrow decoration - from Figma design */}
      <div className="hidden md:block fixed left-8 top-32 w-16 h-16 opacity-20">
        <svg className="w-full h-full" fill="white" viewBox="0 0 83.6396 147.279">
          <path d={svgPaths.p229ff380} />
        </svg>
      </div>

      <div className="space-y-6">
        {/* Title Input - matches Figma design */}
        <div>
          <label className="block text-sm text-white/60 mb-2">Title / Mood / Emoji</label>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-[#222] shadow-[4px_4px_4px_0px_rgba(255,255,255,0.25)] rounded-lg p-6">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Give this moment a title..."
                className="w-full bg-transparent border-none outline-none text-lg"
              />
            </div>
            <div className="bg-[#222] shadow-[4px_4px_4px_0px_rgba(255,255,255,0.25)] rounded-lg p-6">
              <input
                type="text"
                value={mood}
                onChange={(e) => setMood(e.target.value)}
                placeholder="Emoji or mood..."
                className="w-full bg-transparent border-none outline-none text-lg text-center text-4xl"
                maxLength={8}
              />
            </div>
          </div>
        </div>

        {/* Optional photos and videos */}
        <div className="bg-[#222] shadow-[4px_4px_4px_0px_rgba(255,255,255,0.25)] rounded-lg p-6">
          <div className="flex items-center gap-3 mb-3">
            <ImageIcon className="w-5 h-5 text-white/40" />
            <span className="text-white/60">Add photos or a video (optional, up to {MAX_MEDIA})</span>
          </div>

          {picked.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3">
              {picked.map((p, i) => (
                <div key={p.key} className="relative aspect-square rounded-lg overflow-hidden bg-black">
                  {p.isVideo ? (
                    <video src={p.preview} muted playsInline preload="metadata" className="w-full h-full object-cover" />
                  ) : (
                    <img src={p.preview} alt={p.file.name} className="w-full h-full object-cover" />
                  )}
                  {upload?.index === i && (
                    <div className="absolute inset-x-0 bottom-0 h-1.5 bg-black/50">
                      <div className="h-full bg-[#4a6fa5]" style={{ width: `${upload.progress * 100}%` }} />
                    </div>
                  )}
                  {!busy && (
                    <button
                      type="button"
                      onClick={() => removeFile(p.key)}
                      className="absolute top-1.5 right-1.5 bg-black/60 rounded-full p-1 hover:bg-black/80"
                      aria-label={`Remove ${p.file.name}`}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {picked.length < MAX_MEDIA && (
            <button
              type="button"
              disabled={busy}
              onClick={() => fileInput.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                addFiles(e.dataTransfer.files);
              }}
              className="w-full border-2 border-dashed border-white/20 rounded-lg py-8 text-white/40 hover:border-white/40 hover:text-white/60 transition-colors disabled:opacity-40"
            >
              Tap to take or choose a photo or video, or drag one here
            </button>
          )}
          {/* On a phone this offers the camera or your library. */}
          <input
            ref={fileInput}
            type="file"
            accept="image/*,video/*"
            multiple
            hidden
            data-testid="media-input"
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = '';
            }}
          />
          {fileError && <p className="mt-3 text-sm text-red-400" role="alert">{fileError}</p>}
        </div>

        {/* Reflection Prompts - matches Figma design */}
        <div className="bg-[#222] shadow-[4px_4px_4px_0px_rgba(255,255,255,0.25)] rounded-lg p-6">
          <p className="text-sm text-white/60 mb-6">
            Reflect on today with a few prompts to help capture the essence of this moment
          </p>

          <div className="space-y-6">
            {selectedPrompts.map((prompt, index) => (
              <div key={index}>
                <label className="block text-base font-semibold mb-3">{prompt}</label>
                <textarea
                  value={answers[prompt] || ''}
                  onChange={(e) =>
                    setAnswers({ ...answers, [prompt]: e.target.value })
                  }
                  placeholder="Your thoughts..."
                  className="w-full bg-[#1a2332] rounded-lg p-4 min-h-[100px] resize-none border border-white/10 focus:border-[#4a6fa5] outline-none transition-colors"
                />
              </div>
            ))}
          </div>
        </div>

        {/* Submit Button - matches Figma design */}
        <div className="flex justify-center pt-4">
          <button
            onClick={() => void handleSubmit()}
            disabled={!title.trim() || !mood.trim() || busy}
            className="bg-[#222] shadow-[4px_4px_4px_0px_rgba(255,255,255,0.25)] rounded-full px-16 py-4 text-lg font-medium hover:bg-[#2a2a2a] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {buttonLabel}
          </button>
        </div>

        {uploadError && (
          <p className="text-center text-sm text-red-400" role="alert">
            Couldn't upload: {uploadError}
          </p>
        )}
        {createEntry.isError && (
          <p className="text-center text-sm text-red-400" role="alert">
            Couldn't save: {createEntry.error.message}
          </p>
        )}

        <p className="text-center text-sm text-white/40 mt-4">
          {new Date().toLocaleDateString('en-US', {
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric'
          })}
        </p>
      </div>
    </div>
  );
}
