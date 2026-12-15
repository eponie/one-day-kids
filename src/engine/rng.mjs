/**
 * Seedable PRNG (Mulberry32) and weighted sampling utilities.
 * Zero-dependency ES Module compatible with both Node.js and browsers.
 */

/**
 * Hash an arbitrary string into a 32-bit unsigned integer (FNV-1a).
 * @param {string} str
 * @returns {number}
 */
export function hashSeed(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Create a deterministic Mulberry32 PRNG function returning floats in [0, 1).
 * If seed is omitted/null/undefined, a random 32-bit seed is used.
 * @param {number | string} [seed]
 * @returns {() => number}
 */
export function createRng(seed) {
  let state;
  if (seed === undefined || seed === null) {
    state = (Math.floor(Math.random() * 0x100000000)) >>> 0;
  } else if (typeof seed === "string") {
    state = hashSeed(seed);
  } else if (typeof seed === "number" && Number.isFinite(seed)) {
    state = (seed >>> 0);
  } else {
    throw new TypeError(`Invalid seed: ${String(seed)}`);
  }

  return function mulberry32() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Pick one item from an array using weights returned by `weightFn`.
 * Falls back to uniform selection if all weights are <= 0.
 * @template T
 * @param {readonly T[]} items
 * @param {(item: T) => number} weightFn
 * @param {() => number} [rng=Math.random]
 * @returns {T}
 */
export function weightedPick(items, weightFn, rng = Math.random) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new RangeError("weightedPick requires a non-empty array");
  }

  const weights = new Array(items.length);
  let total = 0;
  for (let i = 0; i < items.length; i++) {
    const raw = weightFn(items[i]);
    const w = Number.isFinite(raw) && raw > 0 ? raw : 0;
    weights[i] = w;
    total += w;
  }

  if (total <= 0) {
    const idx = Math.min(items.length - 1, Math.floor(rng() * items.length));
    return items[idx];
  }

  const threshold = rng() * total;
  let cumulative = 0;
  for (let i = 0; i < items.length; i++) {
    cumulative += weights[i];
    if (threshold < cumulative) {
      return items[i];
    }
  }
  return items[items.length - 1];
}

/**
 * Pick one key from a probability/weight map `{ [key]: weight }`.
 * @template {string} K
 * @param {Record<K, number>} probMap
 * @param {() => number} [rng=Math.random]
 * @returns {K}
 */
export function weightedPickMap(probMap, rng = Math.random) {
  if (!probMap || typeof probMap !== "object") {
    throw new TypeError("weightedPickMap requires an object");
  }
  const entries = Object.entries(probMap);
  if (entries.length === 0) {
    throw new RangeError("weightedPickMap requires at least one entry");
  }
  const [key] = weightedPick(entries, ([, w]) => w, rng);
  return /** @type {K} */ (key);
}

/**
 * Sample a boolean with probability `p` (clamped to [0, 1]).
 * @param {number} p
 * @param {() => number} [rng=Math.random]
 * @returns {boolean}
 */
export function bernoulli(p, rng = Math.random) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(p) ? p : 0));
  return rng() < clamped;
}

/**
 * Sample a non-negative integer from a Poisson(lambda) distribution, capped at `max`.
 * @param {number} lambda
 * @param {number} [max=8]
 * @param {() => number} [rng=Math.random]
 * @returns {number}
 */
export function poissonSample(lambda, max = 8, rng = Math.random) {
  if (!Number.isFinite(lambda) || lambda <= 0) return 0;
  const L = Math.exp(-Math.min(lambda, 20));
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rng();
  } while (p > L && k <= max + 1);
  return Math.min(max, k - 1);
}
