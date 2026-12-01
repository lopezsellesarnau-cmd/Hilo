import { createPicture, Canvas, matchFont, PathOp, Picture, Skia, type SkPath } from '@shopify/react-native-skia';
import { useEffect, useMemo, useRef } from 'react';
import { Platform, View, type GestureResponderEvent } from 'react-native';
import { runOnUI, useDerivedValue, useFrameCallback, useReducedMotion, useSharedValue } from 'react-native-reanimated';

import { BOT_BODIES, FACES } from '@/components/live-bot';
import { colors } from '@/theme';

/**
 * The welcome's Hilo made of ink dots (the StackD Dot morph, prototype of 1 Dec 2026).
 * The swarm holds a shape and turns into the next one every few seconds: Hilo → "Hi!" → "Hilo" → Hilo.
 * A finger stirs the dots like water; a quick tap jumps to the next shape, spreading from where you touched.
 * Dots shrink while they fly and grow back as they land. Drawn with Skia on the UI thread.
 * The web shows the plain bot instead (dot-morph.web.tsx): Skia on the web needs its own WebAssembly setup.
 */

const N = 620; // dots in every shape
const EVERY = 3200; // ms between shapes when nobody touches it
const WAVE = 0.7; // px per ms the new shape spreads from the tap

type Props = { width: number; height: number; words: [string, string] };

/** The hexagon Hilo with its two eyes cut out, fitted into the box. */
function botPath(w: number, h: number): SkPath {
  const s = Math.min(w, h) * 0.86;
  const body = BOT_BODIES.hexagon;
  const { w: ew, h: eh, spacing } = FACES.stackd;
  const p = Skia.Path.MakeFromSVGString(body.d)!;
  const eyes = Skia.Path.Make();
  for (const side of [-1, 1]) eyes.addRRect(Skia.RRectXY(Skia.XYWHRect(body.cx + side * spacing - ew / 2, body.cy - eh / 2, ew, eh), ew / 2, ew / 2));
  const face = Skia.Path.MakeFromOp(p, eyes, PathOp.Difference)!;
  const m = Skia.Matrix();
  m.translate((w - s) / 2, (h - s) / 2);
  m.scale(s / 100, s / 100);
  face.transform(m);
  return face;
}

/** A word in bold, centred and as big as fits. */
function wordPath(word: string, w: number, h: number): SkPath {
  const font = matchFont({ fontFamily: Platform.select({ ios: 'Helvetica Neue', default: 'sans-serif' }), fontSize: 100, fontWeight: 'bold' });
  const raw = Skia.Path.MakeFromText(word, 0, 0, font)!;
  const b = raw.computeTightBounds();
  const k = Math.min((w * 0.86) / b.width, (h * 0.62) / b.height);
  const m = Skia.Matrix();
  m.translate(w / 2 - (b.x + b.width / 2) * k, h / 2 - (b.y + b.height / 2) * k);
  m.scale(k, k);
  raw.transform(m);
  return raw;
}

/** N points on a hex grid that fills the shape evenly; never more grid spots than dots, so no holes. */
function sample(path: SkPath, w: number, h: number): number[] {
  const b = path.computeTightBounds();
  let inside = 0;
  for (let y = b.y; y < b.y + b.height; y += 2) for (let x = b.x; x < b.x + b.width; x += 2) if (path.contains(x, y)) inside += 4;
  let sp = Math.sqrt((Math.max(inside, 1) / N) * (2 / Math.sqrt(3)));
  let pts: number[] = [];
  for (let tries = 0; tries < 40; tries++, sp *= 1.015) {
    const rowH = (sp * Math.sqrt(3)) / 2;
    pts = [];
    for (let y = rowH / 2, row = 0; y < h; y += rowH, row++)
      for (let x = sp / 2 + (row % 2) * (sp / 2); x < w; x += sp) if (path.contains(x, y)) pts.push(x, y);
    if (pts.length / 2 <= N) break;
  }
  if (!pts.length) pts.push(w / 2, h / 2);
  const out: number[] = [];
  const count = pts.length / 2;
  for (let i = 0; i < N; i++) {
    const j = Math.floor((i * count) / N);
    out.push(pts[j * 2], pts[j * 2 + 1]);
  }
  return out;
}

/**
 * The indices 0..n-1 ordered by their key, smallest first (shell sort).
 * Plain loops on purpose: the React Compiler lifts inline callbacks (map, sort) out of worklets,
 * and the UI thread can't call them ("Tried to synchronously call a Remote Function").
 */
function byKey(key: number[]): number[] {
  'worklet';
  const idx: number[] = [];
  for (let i = 0; i < key.length; i++) idx.push(i);
  for (let gap = key.length >> 1; gap > 0; gap >>= 1) {
    for (let i = gap; i < idx.length; i++) {
      const v = idx[i];
      let j = i;
      while (j >= gap && key[idx[j - gap]] > key[v]) {
        idx[j] = idx[j - gap];
        j -= gap;
      }
      idx[j] = v;
    }
  }
  return idx;
}

export function DotMorph({ width, height, words }: Props) {
  const reduceMotion = useReducedMotion();
  // the four shapes of the loop, sampled once for this size
  const shapes = useMemo(() => {
    const bot = sample(botPath(width, height), width, height);
    return [bot, sample(wordPath(words[0], width, height), width, height), sample(wordPath(words[1], width, height), width, height)];
  }, [width, height, words]);
  const R = Math.max(1.6, (Math.min(width, height) / 100) * 1.05); // dot radius at rest

  // every dot: where it is, how fast, where it's going, and from when (the wave from the tap)
  const dots = useSharedValue({ x: [...shapes[0]].filter((_, i) => i % 2 === 0), y: [...shapes[0]].filter((_, i) => i % 2 === 1), vx: new Array(N).fill(0), vy: new Array(N).fill(0), hx: [] as number[], hy: [] as number[], at: [] as number[] });
  const hand = useSharedValue<{ x: number; y: number } | null>(null);
  const clock = useSharedValue(0);

  const become = (pts: number[], from: { x: number; y: number } | null, still: boolean) => {
    'worklet';
    const now = clock.get();
    dots.modify((d) => {
      // pair dots by their angle round the tap point, so the swarm turns about where you pressed
      const ox = from ? from.x : width / 2;
      const oy = from ? from.y : height / 2;
      const ka: number[] = [];
      const kb: number[] = [];
      for (let i = 0; i < N; i++) {
        ka.push(Math.atan2(d.y[i] - oy, d.x[i] - ox));
        kb.push(Math.atan2(pts[i * 2 + 1] - oy, pts[i * 2] - ox));
      }
      const a = byKey(ka);
      const b = byKey(kb);
      for (let k = 0; k < N; k++) {
        const i = a[k];
        d.hx[i] = pts[b[k] * 2];
        d.hy[i] = pts[b[k] * 2 + 1];
        d.at[i] = from && !still ? now + Math.hypot(d.x[i] - from.x, d.y[i] - from.y) / WAVE : now;
        if (still) {
          d.x[i] = d.hx[i];
          d.y[i] = d.hy[i];
        }
      }
      return d;
    });
  };

  // settle into the first shape
  useEffect(() => {
    runOnUI(become)(shapes[0], null, true);
  }, [shapes]); // eslint-disable-line react-hooks/exhaustive-deps

  // the loop: next shape every few seconds, or now after a tap
  const index = useRef(0);
  const touched = useRef(0);
  const next = (from: { x: number; y: number } | null) => {
    index.current = (index.current + 1) % shapes.length;
    runOnUI(become)(shapes[index.current], from, reduceMotion);
  };
  useEffect(() => {
    const id = setInterval(() => {
      if (Date.now() - touched.current > EVERY) next(null);
    }, EVERY);
    return () => clearInterval(id);
  }, [shapes, reduceMotion]); // eslint-disable-line react-hooks/exhaustive-deps

  useFrameCallback((f) => {
    const dt = Math.min(2.5, (f.timeSincePreviousFrame ?? 16.67) / 16.67);
    clock.set(f.timeSinceFirstFrame);
    const now = f.timeSinceFirstFrame;
    const p = hand.get();
    dots.modify((d) => {
      for (let i = 0; i < N; i++) {
        // the new home reaches each dot when the wave gets there
        const tx = now >= d.at[i] ? d.hx[i] : d.x[i];
        const ty = now >= d.at[i] ? d.hy[i] : d.y[i];
        d.vx[i] = (d.vx[i] + (tx - d.x[i]) * 0.045 * dt) * Math.pow(0.86, dt);
        d.vy[i] = (d.vy[i] + (ty - d.y[i]) * 0.045 * dt) * Math.pow(0.86, dt);
        // a finger stirs: the dots near it swirl round it
        if (p) {
          const dx = d.x[i] - p.x;
          const dy = d.y[i] - p.y;
          const r = Math.hypot(dx, dy);
          if (r < 70 && r > 0.01) {
            const f2 = (1 - r / 70) * 1.4 * dt;
            d.vx[i] += (-dy / r + (dx / r) * 0.3) * f2;
            d.vy[i] += (dx / r + (dy / r) * 0.3) * f2;
          }
        }
        d.x[i] += d.vx[i] * dt;
        d.y[i] += d.vy[i] * dt;
      }
      return d;
    });
  });

  const picture = useDerivedValue(() => {
    const d = dots.get();
    return createPicture((canvas) => {
      const paint = Skia.Paint();
      paint.setColor(Skia.Color(colors.ink));
      paint.setAntiAlias(true);
      for (let i = 0; i < N; i++) {
        // small while flying, full size once home
        const away = d.hx.length ? Math.hypot(d.hx[i] - d.x[i], d.hy[i] - d.y[i]) : 0;
        canvas.drawCircle(d.x[i], d.y[i], R * (0.45 + 0.55 * Math.max(0, 1 - away / 50)), paint);
      }
    });
  });

  // touches: dragging stirs; only a quick tap that hardly moves changes the shape
  const press = useRef<{ x: number; y: number; at: number; moved: boolean } | null>(null);
  const at = (e: GestureResponderEvent) => ({ x: e.nativeEvent.locationX, y: e.nativeEvent.locationY });
  return (
    <View
      style={{ width, height }}
      accessible
      accessibilityRole="image"
      accessibilityLabel="Hilo"
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={(e) => {
        const p = at(e);
        touched.current = Date.now();
        press.current = { ...p, at: Date.now(), moved: false };
        hand.set(p);
      }}
      onResponderMove={(e) => {
        const p = at(e);
        touched.current = Date.now();
        if (press.current && Math.hypot(p.x - press.current.x, p.y - press.current.y) > 10) press.current.moved = true;
        hand.set(p);
      }}
      onResponderRelease={() => {
        const q = press.current;
        hand.set(null);
        press.current = null;
        if (q && !q.moved && Date.now() - q.at < 350) next({ x: q.x, y: q.y });
      }}
      onResponderTerminate={() => {
        hand.set(null);
        press.current = null;
      }}>
      <Canvas style={{ width, height }} pointerEvents="none">
        <Picture picture={picture} />
      </Canvas>
    </View>
  );
}
