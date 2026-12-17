import { HttpError } from './http.js';

/** What a client sends when creating or editing an entry. */
export interface EntryInput {
  title: string;
  mood: string;
  answers: Record<string, string>;
}

/** What the API returns. */
export interface Entry extends EntryInput {
  id: string;
  createdAt: string;
  updatedAt: string;
}

/** How an entry is stored in DynamoDB. */
export interface EntryItem extends Entry {
  PK: string;
  SK: string;
}

export const LIMITS = {
  title: 200,
  mood: 50,
  answers: 10,
  prompt: 300,
  answer: 5000,
} as const;

export const userPk = (userId: string) => `USER#${userId}`;
export const entrySk = (id: string) => `ENTRY#${id}`;

export const toEntry = ({ PK: _pk, SK: _sk, ...entry }: EntryItem): Entry => entry;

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
  };
};

/** Validates an edit: any subset of the fields, but at least one. */
export const parseEntryPatch = (body: unknown): Partial<EntryInput> => {
  const b = asObject(body);
  const patch: Partial<EntryInput> = {};
  if (b.title !== undefined) patch.title = checkString(b.title, 'title', LIMITS.title);
  if (b.mood !== undefined) patch.mood = checkString(b.mood, 'mood', LIMITS.mood);
  if (b.answers !== undefined) patch.answers = checkAnswers(b.answers);
  if (Object.keys(patch).length === 0) {
    throw new HttpError(400, 'Send at least one of title, mood or answers');
  }
  return patch;
};
