// Grow the dependency graph breadth-first from the project's direct dependencies.

/**
 * @param {{ name: string, deps: { name: string, dev: boolean }[] }} root
 * @param {object} opts
 * @param {(name: string) => Promise<string[]>} [opts.fetchDeps] dependencies of one package; omit to show direct deps only
 * @param {boolean} [opts.includeDev] count devDependencies as direct dependencies
 * @param {number} [opts.maxDepth] levels below the project (1 = direct only)
 * @param {number} [opts.maxNodes] stop adding packages past this many
 * @param {number} [opts.concurrency]
 * @param {(done: number, total: number) => void} [opts.onProgress]
 */
export async function buildGraph(root, opts = {}) {
  const { fetchDeps, includeDev = false, maxDepth = 3, maxNodes = 160, concurrency = 8, onProgress } = opts;
  const nodes = new Map();
  let truncated = false;
  const failed = [];

  let direct = root.deps.filter((d) => includeDev || !d.dev);
  if (direct.length === 0) direct = root.deps; // a tooling-only project: show its dev deps rather than nothing

  for (const d of direct) {
    if (nodes.size >= maxNodes) {
      truncated = true;
      break;
    }
    nodes.set(d.name, { name: d.name, depth: 1, dev: !!d.dev, dependents: new Set([root.name]), deps: new Set() });
  }

  let frontier = [...nodes.keys()];
  let done = 0;
  for (let depth = 1; depth < maxDepth && fetchDeps && frontier.length; depth++) {
    const next = [];
    const queue = [...frontier];
    const worker = async () => {
      while (queue.length) {
        const name = queue.shift();
        let children = [];
        try {
          children = await fetchDeps(name);
        } catch {
          failed.push(name);
        }
        onProgress?.(++done, done + queue.length);
        const parent = nodes.get(name);
        for (const child of children) {
          if (child === name) continue;
          parent.deps.add(child);
          const existing = nodes.get(child);
          if (existing) {
            existing.dependents.add(name);
          } else if (nodes.size < maxNodes) {
            nodes.set(child, { name: child, depth: depth + 1, dev: parent.dev, dependents: new Set([name]), deps: new Set() });
            next.push(child);
          } else {
            truncated = true;
          }
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
    frontier = next;
  }

  const list = [...nodes.values()].map((n) => ({ ...n, dependents: [...n.dependents].sort(), deps: [...n.deps].sort() }));
  return { root: root.name, nodes: list, truncated, failed };
}

/** Headline numbers for the caption under the tree. */
export function summarize(graph) {
  const nodes = graph.nodes;
  const depth = nodes.reduce((m, n) => Math.max(m, n.depth), 0);
  const top = [...nodes].sort((a, b) => b.dependents.length - a.dependents.length || a.name.localeCompare(b.name))[0];
  return {
    count: nodes.length,
    direct: nodes.filter((n) => n.depth === 1).length,
    depth,
    mostShared: top && top.dependents.length > 1 ? { name: top.name, by: top.dependents.length } : null,
  };
}
