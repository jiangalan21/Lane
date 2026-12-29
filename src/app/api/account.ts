import { api } from './client';

/** A suggestion from the Profile page; it's saved and emailed to the owner. */
export const sendFeedback = (message: string) =>
  api<{ id: string }>('/feedback', { method: 'POST', body: JSON.stringify({ message }) });

/** Erases the account: entries, photos, prompt subscriptions and the sign-in. */
export const deleteAccount = () => api<{ deleted: true }>('/account', { method: 'DELETE' });
