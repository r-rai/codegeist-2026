/**
 * Deterministic PRNG and double-pass graphite stroke generator
 * (Wood et al., InfoVis 2012 — Sketchy Rendering for Information Visualization).
 */

export interface SketchyRectOptions {
  inset?: number;
  jitter?: number;
  bow?: number;
}

/** Deterministic 32-bit FNV-1a string hash for seeding Mulberry32. */
export function hashSeed(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Deterministic Mulberry32 PRNG returning floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fmt(n: number): string {
  return n.toFixed(2);
}

function buildSinglePass(
  w: number,
  h: number,
  inset: number,
  jitter: number,
  bow: number,
  rand: () => number,
): string {
  const j = (scale = jitter) => (rand() - 0.5) * 2 * scale;
  const b = () => (rand() - 0.5) * 2 * bow;

  const left = inset;
  const top = inset;
  const right = w - inset;
  const bottom = h - inset;

  const x0 = left + j();
  const y0 = top + j();
  const x1 = right + j();
  const y1 = top + j();
  const x2 = right + j();
  const y2 = bottom + j();
  const x3 = left + j();
  const y3 = bottom + j();

  // Slight hand-drawn corner overshoot and quadratic edge bowing
  const topCtrlX = (x0 + x1) / 2 + j(jitter * 0.5);
  const topCtrlY = (y0 + y1) / 2 + b();

  const rightCtrlX = (x1 + x2) / 2 + b();
  const rightCtrlY = (y1 + y2) / 2 + j(jitter * 0.5);

  const bottomCtrlX = (x2 + x3) / 2 + j(jitter * 0.5);
  const bottomCtrlY = (y2 + y3) / 2 + b();

  const leftCtrlX = (x3 + x0) / 2 + b();
  const leftCtrlY = (y3 + y0) / 2 + j(jitter * 0.5);

  const endX = x0 + j(jitter * 0.7);
  const endY = y0 + j(jitter * 0.7);

  return [
    `M ${fmt(x0)} ${fmt(y0)}`,
    `Q ${fmt(topCtrlX)} ${fmt(topCtrlY)} ${fmt(x1)} ${fmt(y1)}`,
    `Q ${fmt(rightCtrlX)} ${fmt(rightCtrlY)} ${fmt(x2)} ${fmt(y2)}`,
    `Q ${fmt(bottomCtrlX)} ${fmt(bottomCtrlY)} ${fmt(x3)} ${fmt(y3)}`,
    `Q ${fmt(leftCtrlX)} ${fmt(leftCtrlY)} ${fmt(endX)} ${fmt(endY)}`,
  ].join(" ");
}

/**
 * Build two deterministic hand-drawn SVG path passes for a rectangular frame.
 * Identical seedKey + dimensions always produce the exact same graphite strokes.
 */
export function buildSketchyRectPaths(
  width: number,
  height: number,
  seedKey: string,
  opts: SketchyRectOptions = {},
): [string, string] {
  const w = Math.max(width, 32);
  const h = Math.max(height, 32);
  const inset = opts.inset ?? 3.5;
  const jitter = opts.jitter ?? 1.2;
  const bow = opts.bow ?? 1.4;
  const rand = mulberry32(hashSeed(seedKey));

  const pass1 = buildSinglePass(w, h, inset, jitter, bow, rand);
  const pass2 = buildSinglePass(w, h, inset + 0.6, jitter * 1.15, bow * 1.15, rand);
  return [pass1, pass2];
}
