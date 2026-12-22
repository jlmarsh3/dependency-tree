// Hang ornaments on the tree: bigger ornaments for packages more of the graph depends on.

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

export const TREE = {
  cx: 400,
  apexY: 150,
  baseY: 770,
  halfBase: 310,
  // Three stacked layers of branches: [top y, bottom y, half width at the bottom].
  tiers: [
    [140, 400, 150],
    [270, 590, 240],
    [440, 778, 324],
  ],
};

/** Half the tree's outline width at height y (0 above the apex). */
export function halfWidthAt(y, tree = TREE) {
  if (y <= tree.apexY) return 0;
  return ((Math.min(y, tree.baseY) - tree.apexY) / (tree.baseY - tree.apexY)) * tree.halfBase;
}

/** Is a circle fully on one layer of branches (not hanging in the gap between layers)? */
export function onTree(x, y, r, tree = TREE) {
  if (y - r < tree.apexY + 30 || y + r > tree.baseY - 6) return false;
  return tree.tiers.some(([top, bottom, half]) => {
    if (y - r < top + 24 || y + r > bottom - 14) return false;
    const w = ((y - top) / (bottom - top)) * half;
    return Math.abs(x - tree.cx) + r * 1.2 + 4 <= w;
  });
}

export function radiusFor(dependents, count) {
  const base = count > 120 ? 7.5 : count > 60 ? 9.5 : count > 25 ? 12 : 16;
  return Math.min(30, base + 4.2 * Math.sqrt(Math.max(0, dependents - 1)));
}

/**
 * @returns {{ placed: { name: string, x: number, y: number, r: number }[], hidden: string[] }}
 */
export function layoutTree(nodes, seed, tree = TREE) {
  const rand = rng(seed);
  const order = [...nodes].sort((a, b) => b.dependents.length - a.dependents.length || a.depth - b.depth || a.name.localeCompare(b.name));
  const placed = [];
  const hidden = [];
  const gap = 3;

  for (const n of order) {
    let r = radiusFor(n.dependents.length, nodes.length);
    let spot = null;
    for (let shrink = 0; shrink < 4 && !spot; shrink++, r *= 0.82) {
      for (let tries = 0; tries < 400; tries++) {
        // Bias toward the wide lower half so the top doesn't crowd.
        const y = tree.apexY + 30 + Math.sqrt(rand()) * (tree.baseY - tree.apexY - 36);
        const w = halfWidthAt(y, tree);
        const x = tree.cx + (rand() * 2 - 1) * w;
        if (!onTree(x, y, r, tree)) continue;
        if (placed.some((p) => (p.x - x) ** 2 + (p.y - y) ** 2 < (p.r + r + gap) ** 2)) continue;
        spot = { name: n.name, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, r: Math.round(r * 10) / 10 };
        break;
      }
    }
    if (spot) placed.push(spot);
    else hidden.push(n.name);
  }
  return { placed, hidden };
}
