import { HttpError } from './http.js';
import { parseMedia, toMediaView, type Media, type MediaType, type MediaView } from './media.js';

/** What a client sends when creating an entry. */
export interface EntryInput {
  title: string;
  mood: string;
  answers: Record<string, string>;
  media: Media[];
}

/** How an entry is stored in DynamoDB. Entries from before Day 5 have no media. */
export interface EntryItem extends Omit<EntryInput, 'media'> {
  PK: string;
  SK: string;
  id: string;
  media?: Media[];
  createdAt: string;
  updatedAt: string;
}

/** GET /entries/{id}: everything, with read links for each photo or video. */
export interface Entry extends Omit<EntryItem, 'PK' | 'SK' | 'media'> {
  media: MediaView[];
}

/** GET /entries: just enough to draw a card in the feed. */
export interface EntrySummary {
  id: string;
  title: string;
  mood: string;
  createdAt: string;
  updatedAt: string;
  mediaCount: number;
  cover: { type: MediaType; thumbUrl: string | null } | null;
}

/** The attributes the feed needs, so the list query skips answers. */
export const SUMMARY_ATTRIBUTES = ['PK', 'SK', 'id', 'title', 'mood', 'createdAt', 'updatedAt', 'media'];

export const LIMITS = {
  title: 200,
  mood: 50,
  answers: 10,
  prompt: 300,
  answer: 5000,
} as const;

export const userPk = (userId: string) => `USER#${userId}`;
export const entrySk = (id: string) => `ENTRY#${id}`;

export const toEntry = async (userId: string, item: EntryItem): Promise<Entry> => {
  const { PK: _pk, SK: _sk, media = [], ...rest } = item;
  return { ...rest, media: await Promise.all(media.map((m) => toMediaView(userId, m))) };
};

export const toSummary = async (userId: string, item: EntryItem): Promise<EntrySummary> => {
  const media = item.media ?? [];
  const first = media[0];
  // The card shows the first photo's thumbnail. An image without one (for
  // example a HEIC the browser couldn't shrink) falls back to the original.
  let cover: EntrySummary['cover'] = null;
  if (first) {
    const view = await toMediaView(userId, first);
    cover = { type: first.type, thumbUrl: view.thumbUrl ?? (first.type === 'image' ? view.url : null) };
  }
  return {
    id: item.id,
    title: item.title,
    mood: item.mood,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    mediaCount: media.length,
    cover,
  };
};

const checkString = (value: unknown, field: string, max: number): string => {
  if (typeof value !== 'string' || !value.trim()) {
    throw new HttpError(400, `${field} is required`);
  }
  if (value.length > max) throw new HttpError(400, `${field} must be at most ${max} characters`);
  return value.trim();
};

const checkAnswers = (value: unknown): Record<string, string> => {
  if (value === undefined) return {};
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new HttpError(400, 'answers must be an object of prompt to answer');
  }
  const entries = Object.entries(value);
  if (entries.length > LIMITS.answers) {
    throw new HttpError(400, `answers can have at most ${LIMITS.answers} prompts`);
  }
  const out: Record<string, string> = {};
  for (const [prompt, answer] of entries) {
    if (prompt.length > LIMITS.prompt) throw new HttpError(400, 'A prompt is too long');
    if (typeof answer !== 'string') throw new HttpError(400, 'Each answer must be a string');
    if (answer.length > LIMITS.answer) {
      throw new HttpError(400, `Each answer must be at most ${LIMITS.answer} characters`);
    }
    if (answer.trim()) out[prompt] = answer;
  }
  return out;
};

const asObject = (body: unknown): Record<string, unknown> => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new HttpError(400, 'Request body must be a JSON object');
  }
  return body as Record<string, unknown>;
};

/** Validates a full entry for create. */
export const parseEntryInput = (body: unknown): EntryInput => {
  const b = asObject(body);
  return {
    title: checkString(b.title, 'title', LIMITS.title),
    mood: checkString(b.mood, 'mood', LIMITS.mood),
    answers: checkAnswers(b.answers),
    media: parseMedia(b.media),
  };
};

/** Validates an edit: any subset of the fields, but at least one. */
export const parseEntryPatch = (body: unknown): Partial<Omit<EntryInput, 'media'>> => {
  const b = asObject(body);
  if (b.media !== undefined) throw new HttpError(400, "Photos and videos can't be changed after saving yet");
  const patch: Partial<Omit<EntryInput, 'media'>> = {};
  if (b.title !== undefined) patch.title = checkString(b.title, 'title', LIMITS.title);
  if (b.mood !== undefined) patch.mood = checkString(b.mood, 'mood', LIMITS.mood);
  if (b.answers !== undefined) patch.answers = checkAnswers(b.answers);
  if (Object.keys(patch).length === 0) {
    throw new HttpError(400, 'Send at least one of title, mood or answers');
  }
  return patch;
};
