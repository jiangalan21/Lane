import {
  QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import { api, ApiError } from './client';
import type { MediaInput, MediaType } from './media';

export interface MediaView {
  id: string;
  type: MediaType;
  contentType: string;
  hasThumb: boolean;
  /** Signed read links, valid for at least an hour. */
  url: string;
  thumbUrl: string | null;
}

/** A card in the feed (GET /entries). */
export interface EntrySummary {
  id: string;
  title: string;
  mood: string;
  createdAt: string;
  updatedAt: string;
  mediaCount: number;
  cover: { type: MediaType; thumbUrl: string | null } | null;
}

/** A full entry (GET /entries/{id}). */
export interface Entry {
  id: string;
  title: string;
  mood: string;
  answers: Record<string, string>;
  media: MediaView[];
  createdAt: string;
  updatedAt: string;
}

export interface EntryInput {
  title: string;
  mood: string;
  answers: Record<string, string>;
  media: MediaInput[];
}

interface EntryPage {
  entries: EntrySummary[];
  nextCursor: string | null;
}

export const PAGE_SIZE = 20;
/** Start loading the next page this many entries before the end. */
export const PREFETCH_DISTANCE = 8;

const keys = {
  list: ['entries'] as const,
  detail: (id: string) => ['entries', 'detail', id] as const,
};

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Diary data changes only when you change it, so cached pages stay
      // fresh for a while; going back to Home never refetches.
      staleTime: 5 * 60_000,
      retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
    },
  },
});

/** Your entries, newest first, one page at a time. */
export function useEntries() {
  return useInfiniteQuery({
    queryKey: keys.list,
    queryFn: ({ pageParam }) =>
      api<EntryPage>(
        `/entries?limit=${PAGE_SIZE}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

const findCached = (qc: QueryClient, id: string) =>
  qc
    .getQueryData<InfiniteData<EntryPage>>(keys.list)
    ?.pages.flatMap((p) => p.entries)
    .find((e) => e.id === id);

/** The same card shape the feed uses, built from a full entry. */
export const toSummary = (e: Entry): EntrySummary => {
  const first = e.media[0];
  return {
    id: e.id,
    title: e.title,
    mood: e.mood,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    mediaCount: e.media.length,
    cover: first ? { type: first.type, thumbUrl: first.thumbUrl ?? (first.type === 'image' ? first.url : null) } : null,
  };
};

const fetchEntry = (id: string) => api<Entry>(`/entries/${encodeURIComponent(id)}`);

/**
 * One full entry. The feed only holds summaries now, so opening an entry
 * shows its cached title and mood at once (`summary`) while the answers and
 * photos load. Cards prefetch on hover or touch, so usually they're ready.
 */
export function useEntry(id: string) {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: keys.detail(id), queryFn: () => fetchEntry(id) });
  return { ...query, summary: findCached(qc, id) };
}

/** Starts loading an entry before it's opened. */
export function usePrefetchEntry() {
  const qc = useQueryClient();
  return (id: string) => qc.prefetchQuery({ queryKey: keys.detail(id), queryFn: () => fetchEntry(id) });
}

export function useCreateEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: EntryInput) =>
      api<Entry>('/entries', { method: 'POST', body: JSON.stringify(input) }),
    onSuccess: (entry) => {
      // Put the new entry at the top of the first page instead of refetching.
      qc.setQueryData<InfiniteData<EntryPage>>(keys.list, (data) =>
        data
          ? {
              ...data,
              pages: data.pages.map((p, i) => (i === 0 ? { ...p, entries: [toSummary(entry), ...p.entries] } : p)),
            }
          : data,
      );
      qc.setQueryData(keys.detail(entry.id), entry);
    },
  });
}

export function useDeleteEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/entries/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: (_, id) => {
      qc.setQueryData<InfiniteData<EntryPage>>(keys.list, (data) =>
        data
          ? { ...data, pages: data.pages.map((p) => ({ ...p, entries: p.entries.filter((e) => e.id !== id) })) }
          : data,
      );
      qc.removeQueries({ queryKey: keys.detail(id) });
    },
  });
}

/**
 * Prefetch trigger for the entry page: if the opened entry is within
 * PREFETCH_DISTANCE of the end of what's loaded, fetch the next page now,
 * while you're reading, so it's ready when you go back.
 */
export function usePrefetchNearEnd(id: string) {
  const { data, hasNextPage, isFetchingNextPage, fetchNextPage } = useEntries();
  const all = data?.pages.flatMap((p) => p.entries) ?? [];
  const index = all.findIndex((e) => e.id === id);
  return () => {
    if (index >= 0 && all.length - index <= PREFETCH_DISTANCE && hasNextPage && !isFetchingNextPage) {
      void fetchNextPage();
    }
  };
}

/**
 * A stand-in for entries without photos: a soft patch of light in the void,
 * placed differently per entry so no two look the same. Greys only.
 */
export function entryGradient(id: string): string {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const x = 20 + (h % 60);
  const y = 15 + ((h >> 7) % 50);
  return `radial-gradient(circle at ${x}% ${y}%, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.06) 38%, rgba(255,255,255,0.02) 70%), #1c1d21`;
}

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

/** The local calendar day of an entry, as YYYY-MM-DD. */
export const localDay = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** "Yesterday", "3 days ago", "Two weeks ago"... for the Tonight screen. */
export function timeAgo(iso: string, now = new Date()): string {
  const day = 86_400_000;
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(now) - start(new Date(iso))) / day);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 14) return 'A week ago';
  if (days < 31) return `${Math.floor(days / 7)} weeks ago`;
  if (days < 365) return new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
  return new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}
