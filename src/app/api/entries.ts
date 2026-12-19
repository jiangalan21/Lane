import {
  QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import { api, ApiError } from './client';

export interface Entry {
  id: string;
  title: string;
  mood: string;
  answers: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

export interface EntryInput {
  title: string;
  mood: string;
  answers: Record<string, string>;
}

interface EntryPage {
  entries: Entry[];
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

/**
 * One entry. Opening an entry from Home renders straight from the cached
 * list with no request; only a deep link or refresh hits GET /entries/{id}.
 */
export function useEntry(id: string) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: keys.detail(id),
    queryFn: () => api<Entry>(`/entries/${encodeURIComponent(id)}`),
    initialData: () => findCached(qc, id),
  });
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
              pages: data.pages.map((p, i) => (i === 0 ? { ...p, entries: [entry, ...p.entries] } : p)),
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

/** A stable placeholder gradient per entry until photos arrive (Day 5). */
export function entryGradient(id: string): string {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const a = h % 360;
  const b = (a + 40 + (h >> 9) % 60) % 360;
  return `linear-gradient(135deg, hsl(${a} 60% 55%) 0%, hsl(${b} 55% 35%) 100%)`;
}

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
