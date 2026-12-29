import { useRef, type TouchEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { TAB_PATHS } from './TabBar';

/** A swipe has to travel this far (px) sideways, and mostly sideways, to count. */
const SWIPE_DISTANCE = 70;
const MOSTLY_SIDEWAYS = 2;
/** Slower than this (ms) is a drag or a read, not a swipe. */
const SWIPE_TIME = 700;
/** Touches this close (px) to the screen's sides belong to the phone's own back gesture. */
const EDGE = 24;
/** Places a sideways swipe means something else: typing, the tab bar, a video's scrubber. */
const NOT_HERE = 'input, textarea, select, video, nav, [data-no-swipe]';

let animatedBack = false;
/** Lane's own "back" (button or swipe): the next back move should still animate. */
export function markAnimatedBack() {
  animatedBack = true;
}
/** True once after markAnimatedBack. */
export function takeAnimatedBack() {
  const was = animatedBack;
  animatedBack = false;
  return was;
}

/**
 * Swipe sideways anywhere on a tab to go to the tab beside it: left for the
 * next one, right for the one before. On an entry, swiping right goes back.
 * Vertical scrolling is left alone. Spread the result onto the page wrapper.
 */
export function useTabSwipe(tab: number) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const start = useRef<{ x: number; y: number; t: number } | null>(null);

  const onTouchStart = (e: TouchEvent) => {
    const t = e.touches[0];
    const blocked = e.target instanceof Element && e.target.closest(NOT_HERE);
    const atEdge = t.clientX < EDGE || t.clientX > window.innerWidth - EDGE;
    start.current = e.touches.length === 1 && !blocked && !atEdge ? { x: t.clientX, y: t.clientY, t: Date.now() } : null;
  };

  const onTouchEnd = (e: TouchEvent) => {
    const s = start.current;
    start.current = null;
    if (!s) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - s.x;
    const dy = t.clientY - s.y;
    if (Math.abs(dx) < SWIPE_DISTANCE || Math.abs(dx) < Math.abs(dy) * MOSTLY_SIDEWAYS) return;
    if (Date.now() - s.t > SWIPE_TIME) return;
    // Selecting text isn't a swipe.
    if (window.getSelection()?.toString()) return;

    if (tab >= 0) {
      const next = tab + (dx < 0 ? 1 : -1);
      if (next >= 0 && next < TAB_PATHS.length) navigate(TAB_PATHS[next]);
    } else if (dx > 0 && pathname.startsWith('/post/')) {
      markAnimatedBack();
      navigate(-1);
    }
  };

  return { onTouchStart, onTouchEnd, onTouchCancel: () => (start.current = null) };
}
