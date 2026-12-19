import type { CSSProperties, ReactNode } from 'react';

/**
 * The StackD Finish rainbow (cyan, violet, pink, amber), for the staff web: a light that slides round an
 * edge while something works (locking, unlocking a document), and a halo that turns round a bot.
 * Web only (the staff pages are), so plain CSS: a gradient masked to a thin ring.
 */
export const RAINBOW = ['#5ee7ff', '#a78bfa', '#ff7ab6', '#ffc56b'];
const VIOLET = '#a78bfa';

const css = `
@keyframes hilo-rainbow-slide { to { background-position: -200% 0; } }
@keyframes hilo-rainbow-spin { to { transform: rotate(360deg); } }
@keyframes hilo-rainbow-in { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .hilo-rainbow { animation: none !important; } }
`;
let injected = false;
function inject() {
  if (injected || typeof document === 'undefined') return;
  injected = true;
  const el = document.createElement('style');
  el.textContent = css;
  document.head.appendChild(el);
}

const ring: CSSProperties = {
  WebkitMask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
  WebkitMaskComposite: 'xor',
  maskComposite: 'exclude',
};

/** A thin rainbow sliding round its parent's edge (the parent needs position relative and the radius) */
export function RainbowEdge({ radius, width = 1.6 }: { radius: number; width?: number }) {
  inject();
  return (
    <div
      aria-hidden
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        borderRadius: radius,
        boxShadow: `0 0 14px ${VIOLET}40`,
        animation: 'hilo-rainbow-in .3s ease-out',
      }}>
      <div
        className="hilo-rainbow"
        style={{
          ...ring,
          position: 'absolute',
          inset: 0,
          borderRadius: radius,
          padding: width,
          background: `linear-gradient(90deg, ${[...RAINBOW, RAINBOW[0]].join(', ')})`,
          backgroundSize: '200% 100%',
          animation: 'hilo-rainbow-slide 2.86s linear infinite',
        }}
      />
    </div>
  );
}

/** A rainbow ring turning round a bot (or anything round), as Save's halo on the Mac */
export function RainbowHalo({ size, children, on = true }: { size: number; children: ReactNode; on?: boolean }) {
  inject();
  const pad = Math.max(3, Math.round(size * 0.14));
  return (
    <div style={{ position: 'relative', width: size, height: size, flex: 'none' }}>
      {on ? (
        <div
          aria-hidden
          className="hilo-rainbow"
          style={{
            ...ring,
            position: 'absolute',
            inset: -pad,
            borderRadius: '50%',
            padding: 1.6,
            background: `conic-gradient(${[...RAINBOW, RAINBOW[0]].join(', ')})`,
            filter: `drop-shadow(0 0 4px ${VIOLET}80)`,
            animation: 'hilo-rainbow-spin 1.6s linear infinite, hilo-rainbow-in .3s ease-out',
          }}
        />
      ) : null}
      {children}
    </div>
  );
}
