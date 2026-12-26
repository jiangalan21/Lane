import { memo } from 'react';

// A repeatable "random" so the dust sits in the same places on every render.
const rand = (n: number) => {
  const x = Math.sin(n * 9301 + 49297) * 233280;
  return x - Math.floor(x);
};

const DUST = Array.from({ length: 60 }, (_, i) => {
  const o = 0.12 + rand(i + 3) * 0.5;
  const size = 1 + rand(i + 7) * 1.8;
  return {
    left: `${rand(i) * 100}%`,
    top: `${rand(i + 99) * 100}%`,
    width: size,
    height: size,
    opacity: o,
    '--o': o,
    animationDuration: `${3 + rand(i + 5) * 5}s`,
    animationDelay: `${rand(i + 11) * -6}s`,
  } as React.CSSProperties;
});

const STREAM = 'M-100 610 C 250 470, 560 760, 900 600 S 1420 450, 1750 560';

/** The endless void behind every screen: dust and slow streams of light. */
export default memo(function VoidBackground({ dim = false }: { dim?: boolean }) {
  return (
    <div className="void" aria-hidden="true">
      <svg
        className="void-streams"
        style={{ opacity: dim ? 0.45 : 1 }}
        viewBox="0 0 1600 900"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
      >
        <path className="haze" d={STREAM} />
        <path className="thread" d={STREAM} />
        <path className="thread faint" d="M-100 660 C 300 560, 600 800, 940 660 S 1440 540, 1750 620" />
        <path className="haze wide" d="M-100 700 C 320 640, 640 840, 980 720 S 1460 640, 1750 710" />
      </svg>
      {DUST.map((style, i) => (
        <span key={i} className="void-dust" style={style} />
      ))}
    </div>
  );
});
