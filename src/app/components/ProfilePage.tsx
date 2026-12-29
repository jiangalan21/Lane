import { useNavigate } from 'react-router';
import PromptSettings from './PromptSettings';
import FeedbackCard from './FeedbackCard';
import DeleteAccount from './DeleteAccount';
import { queryClient, useEntries } from '../api/entries';
import { signOut } from '../auth/session';
import { disablePrompts } from '../push/push';

/** Kept small on purpose: Lane is a private space, not a social profile. */
export default function ProfilePage() {
  const navigate = useNavigate();
  const { data, hasNextPage } = useEntries();
  const count = data?.pages.reduce((n, p) => n + p.entries.length, 0);
  const oldest = data?.pages.at(-1)?.entries.at(-1)?.createdAt;

  const onSignOut = async () => {
    // Stop prompts on this device first (that call still needs the token).
    await disablePrompts().catch(() => undefined);
    queryClient.clear(); // drop cached entries before anyone else signs in
    void signOut();
    navigate('/');
  };

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col items-center gap-3 pt-6">
        <div className="w-[84px] h-[84px] rounded-full bg-white/[0.06] shadow-[0_0_50px_rgba(255,255,255,0.08)] flex items-center justify-center">
          <img src="/logo-light.png" alt="" className="w-[38px] h-[38px]" />
        </div>
        {count !== undefined && (
          <span className="text-xs tracking-[0.1em] text-white/60">
            {count}
            {hasNextPage ? '+' : ''} {count === 1 ? 'exhibit' : 'exhibits'}
            {oldest && !hasNextPage
              ? ` since ${new Date(oldest).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}`
              : ''}
          </span>
        )}
      </div>

      <div className="glass rounded-[18px] overflow-hidden">
        <PromptSettings />
      </div>

      <div className="glass rounded-[18px] overflow-hidden">
        <FeedbackCard />
      </div>

      <div className="glass rounded-[18px] overflow-hidden">
        <button
          onClick={() => void onSignOut()}
          className="w-full min-h-14 px-[18px] text-left text-sm text-white/60 hover:text-white transition-colors"
        >
          Sign out
        </button>
        <div className="h-px bg-white/[0.06] mx-[18px]" />
        <DeleteAccount />
      </div>
    </div>
  );
}
