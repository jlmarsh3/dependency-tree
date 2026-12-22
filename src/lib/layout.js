// Hang ornaments on a 3D tree: bigger ornaments for packages more of the graph depends on.
// Units are scene units; y is up, the ground is y = 0.

/** Small, fast, seedable PRNG so the same repo always grows the same tree. */
export function rng(seedText) {
  let h = 1779033703 ^ String(seedText).length;
  for (const ch of String(seedText)) {
    h = Math.imul(h ^ ch.charCodeAt(0), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Stacked cones of branches: [base y, tip y, base radius]. */
export const TIERS = [
  [0.7, 3.4, 2.5],
  [2.0, 4.5, 1.95],
  [3.1, 5.4, 1.4],
  [4.1, 6.2, 0.85],
];
export const APEX_Y = 6.2;
export const ORNAMENT_Y = [0.95, 5.55];

/** Distance from the trunk to the outside of the branches at height y. */
export function surfaceRadius(y) {
  let r = 0;
  for (const [base, tip, rb] of TIERS) if (y >= base && y <= tip) r = Math.max(r, (rb * (tip - y)) / (tip - base));
  return r;
}

/** Just under the drooping edge of the layer above, an ornament would be hidden from most angles. */
export function underSkirt(y) {
  return TIERS.some(([base]) => base > y && base - y < 0.45);
}

export function radiusFor(dependents, count) {
  const base = count > 120 ? 0.11 : count > 60 ? 0.13 : count > 25 ? 0.16 : 0.2;
  return Math.min(0.38, base + 0.075 * Math.sqrt(Math.max(0, dependents - 1)));
}

/** How far out from the branch surface an ornament's centre sits (it nestles in a little). */
export const NESTLE = 0.55;

/**
 * @returns {{ placed: { name: string, x: number, y: number, z: number, r: number }[], hidden: string[] }}
 */
export function layoutTree(nodes, seed) {
  const rand = rng(seed);
  const order = [...nodes].sort((a, b) => b.dependents.length - a.dependents.length || a.depth - b.depth || a.name.localeCompare(b.name));
  const placed = [];
  const hidden = [];
  const gap = 0.035;
  const [y0, y1] = ORNAMENT_Y;
  const maxR = surfaceRadius(y0);

  for (const n of order) {
    let r = radiusFor(n.dependents.length, nodes.length);
    let spot = null;
    for (let shrink = 0; shrink < 4 && !spot; shrink++, r *= 0.82) {
      for (let tries = 0; tries < 600 && !spot; tries++) {
        const y = y0 + rand() * (y1 - y0);
        const s = surfaceRadius(y);
        if (rand() * maxR > s) continue; // spread by surface area: wider rings get more ornaments
        if (y - r < y0 - 0.2 || s < r * 1.2 || underSkirt(y + r * 0.5)) continue;
        const a = rand() * Math.PI * 2;
        const d = s + r * NESTLE;
        const x = Math.cos(a) * d;
        const z = Math.sin(a) * d;
        if (placed.some((p) => (p.x - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2 < (p.r + r + gap) ** 2)) continue;
        const round = (v) => Math.round(v * 1000) / 1000;
        spot = { name: n.name, x: round(x), y: round(y), z: round(z), r: round(r) };
      }
    }
    if (spot) placed.push(spot);
    else hidden.push(n.name);
  }
  return { placed, hidden };
}
