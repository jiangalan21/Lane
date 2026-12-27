import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';

interface Wisp {
  id: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  size: number;
  dur: number;
}

const PER_TAP = 12;
const MAX_ALIVE = 60;
/** Only things you can press give off light; empty space and text stay still. */
const PRESSABLE = 'button, a[href], [role="button"], [role="switch"], [role="tab"]';

/**
 * When you press a button, a few specks of light drift off and fade. One
 * listener on the document, so every button and link gets it without wiring
 * each one.
 * Off when the phone asks for reduced motion.
 */
export default function Wisps() {
  const reduce = useReducedMotion();
  const [wisps, setWisps] = useState<Wisp[]>([]);
  const seq = useRef(0);

  useEffect(() => {
    if (reduce) return;
    const timers = new Set<number>();
    const onDown = (e: PointerEvent) => {
      const target = e.target instanceof Element ? e.target.closest(PRESSABLE) : null;
      if (!target || target.matches(':disabled, [aria-disabled="true"]')) return;
      const born: Wisp[] = Array.from({ length: PER_TAP }, () => {
        const angle = Math.random() * Math.PI * 2;
        const dist = 30 + Math.random() * 60;
        return {
          id: ++seq.current,
          x: e.clientX,
          y: e.clientY,
          dx: Math.cos(angle) * dist,
          dy: Math.sin(angle) * dist - 30, // light rises
          size: 2 + Math.random() * 2.5,
          dur: 700 + Math.random() * 700,
        };
      });
      const ids = new Set(born.map((w) => w.id));
      setWisps((all) => [...all, ...born].slice(-MAX_ALIVE));
      const t = window.setTimeout(() => {
        timers.delete(t);
        setWisps((all) => all.filter((w) => !ids.has(w.id)));
      }, 1500);
      timers.add(t);
    };
    document.addEventListener('pointerdown', onDown, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', onDown);
      timers.forEach((t) => clearTimeout(t));
    };
  }, [reduce]);

  return (
    <div aria-hidden="true">
      {wisps.map((w) => (
        <span
          key={w.id}
          className="wisp"
          style={
            {
              left: w.x - w.size / 2,
              top: w.y - w.size / 2,
              width: w.size,
              height: w.size,
              '--dx': `${w.dx}px`,
              '--dy': `${w.dy}px`,
              '--dur': `${w.dur}ms`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
