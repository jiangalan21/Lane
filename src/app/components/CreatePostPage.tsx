import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { markButtonBack } from '../nav';
import { ChevronLeft, X } from 'lucide-react';
import { useCreateEntry } from '../api/entries';
import { takeCaptures } from '../capture';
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

  const addFiles = (files: FileList | File[] | null) => {
    if (!files) return;
    const current = pickedRef.current;
    const room = MAX_MEDIA - current.length;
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
    pickedRef.current = [...current, ...next];
    setPicked(pickedRef.current);
    setFileError(errors[0] ?? null);
  };

  // A photo taken from the + button lands here, even if it comes back after
  // the page opened.
  const addFilesRef = useRef(addFiles);
  addFilesRef.current = addFiles;
  useEffect(() => takeCaptures((files) => addFilesRef.current(files)), []);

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
      : 'Keep it';

  const field = 'w-full bg-white/[0.06] rounded-2xl px-[18px] py-4 outline-none font-light placeholder:text-white/45 focus:bg-white/[0.09] transition-colors';
  const [first, ...others] = selectedPrompts;

  return (
    <div className="flex flex-col gap-7">
      <header className="flex items-center justify-between">
        <button onClick={() => {
          markButtonBack();
          navigate(-1);
        }} aria-label="Back" className="-ml-2 w-11 h-11 flex items-center justify-center text-white/70">
          <ChevronLeft className="w-6 h-6" strokeWidth={1.2} />
        </button>
        <span className="label">
          {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
        </span>
      </header>

      {/* Tonight's question leads, large and quiet. */}
      <div className="flex flex-col gap-4">
        <span className="label">{fromNotification ? "Tonight's prompt" : 'A question to sit with'}</span>
        <label htmlFor="prompt-0" className="text-[28px] leading-[1.25] font-extralight">
          {first}
        </label>
        <textarea
          id="prompt-0"
          value={answers[first] || ''}
          onChange={(e) => setAnswers({ ...answers, [first]: e.target.value })}
          placeholder="Take a breath. Write slowly."
          className={`${field} min-h-[180px] resize-none text-[15px] leading-[1.65]`}
        />
      </div>

      {/* Photos and videos, optional. */}
      <div className="flex flex-col gap-3">
        <span className="label">Pictures, if you have them</span>
        {picked.length > 0 && (
          <div className="grid grid-cols-4 gap-2">
            {picked.map((p, i) => (
              <div key={p.key} className="relative aspect-square rounded-lg overflow-hidden bg-black">
                {p.isVideo ? (
                  <video src={p.preview} muted playsInline preload="metadata" className="w-full h-full object-cover" />
                ) : (
                  <img src={p.preview} alt={p.file.name} className="w-full h-full object-cover" />
                )}
                {upload?.index === i && (
                  <div className="absolute inset-x-0 bottom-0 h-1 bg-black/50">
                    <div className="h-full bg-white/85" style={{ width: `${upload.progress * 100}%` }} />
                  </div>
                )}
                {!busy && (
                  <button
                    type="button"
                    onClick={() => removeFile(p.key)}
                    className="absolute top-1 right-1 bg-black/60 rounded-full p-1 hover:bg-black/80"
                    aria-label={`Remove ${p.file.name}`}
                  >
                    <X className="w-3.5 h-3.5" />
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
            className="glass h-[50px] rounded-full text-sm tracking-wide disabled:opacity-40"
          >
            Add a photo or video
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
        {fileError && <p className="text-sm text-white/80" role="alert">{fileError}</p>}
      </div>

      {/* The rest of the reflection. */}
      {others.map((prompt, index) => (
        <div key={prompt} className="flex flex-col gap-3">
          <label htmlFor={`prompt-${index + 1}`} className="text-[17px] font-light leading-snug text-white/85">
            {prompt}
          </label>
          <textarea
            id={`prompt-${index + 1}`}
            value={answers[prompt] || ''}
            onChange={(e) => setAnswers({ ...answers, [prompt]: e.target.value })}
            placeholder="If something comes to mind…"
            className={`${field} min-h-[100px] resize-none text-[15px] leading-[1.65]`}
          />
        </div>
      ))}

      <div className="flex flex-col gap-2">
        <label htmlFor="title" className="label">Name this memory</label>
        <input id="title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Sunset from the roof" className={`${field} text-base`} />
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor="mood" className="label">Tonight's mood, in a word</label>
        <input id="mood" type="text" value={mood} onChange={(e) => setMood(e.target.value)} placeholder="Calm, restless, grateful…" maxLength={30} autoCapitalize="none" className={`${field} text-base`} />
      </div>

      <button
        onClick={() => void handleSubmit()}
        disabled={!title.trim() || !mood.trim() || busy}
        className="h-[50px] rounded-full bg-white/85 text-[#111214] text-sm tracking-wide transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {buttonLabel}
      </button>

      {uploadError && (
        <p className="text-center text-sm text-white/80" role="alert">
          Couldn't upload: {uploadError}
        </p>
      )}
      {createEntry.isError && (
        <p className="text-center text-sm text-white/80" role="alert">
          Couldn't save: {createEntry.error.message}
        </p>
      )}
    </div>
  );
}
