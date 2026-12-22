// Public data sources, all called straight from the visitor's browser: GitHub raw files and the npm registry.
import { parseManifest } from "./manifest.js";

export const RATE_LIMITED =
  "GitHub is limiting lookups from your connection for a few minutes. Try again shortly, or drop the project's manifest file onto the page instead.";

const MANIFESTS = ["package.json", "pyproject.toml", "requirements.txt", "go.mod"];

async function getText(url) {
  const res = await fetch(url);
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
  return res.text();
}

/** Find and parse the first manifest at a repo's root (or the folder in the URL). */
export async function loadRepo({ owner, repo, ref, path }, fetchText = getText) {
  const refs = ref ? [ref] : ["HEAD", "main", "master"];
  const dir = path ? `${path}/` : "";
  let empty = null; // a manifest with no dependencies, used only if nothing better turns up
  for (const r of refs) {
    for (const file of MANIFESTS) {
      try {
        const text = await fetchText(`https://raw.githubusercontent.com/${owner}/${repo}/${r}/${dir}${file}`);
        const parsed = parseManifest(file, text);
        const found = { ...parsed, name: parsed.ecosystem === "npm" && parsed.name !== "package.json" ? parsed.name : repo };
        if (found.deps.length) return found;
        empty ??= found;
      } catch (e) {
        if (e.status === 403 || e.status === 429) throw new Error(RATE_LIMITED);
        if (e.status && e.status !== 404) throw new Error(`GitHub said ${e.status}. Is the repo public?`);
      }
    }
    if (empty) return empty;
  }
  // Last try: a .NET project file at the root, found through the (rate-limited) contents API.
  try {
    const list = JSON.parse(await fetchText(`https://api.github.com/repos/${owner}/${repo}/contents/${path ?? ""}`));
    const proj = Array.isArray(list) && list.find((f) => /\.(cs|fs)proj$/i.test(f.name));
    if (proj) return { ...parseManifest(proj.name, await fetchText(proj.download_url)), name: repo };
  } catch (e) {
    // The contents API allows 60 anonymous lookups an hour per visitor; say so instead of "not found".
    if (e.status === 403 || e.status === 429) throw new Error(RATE_LIMITED);
  }
  throw new Error(`Couldn't find a package.json, pyproject.toml, requirements.txt, go.mod or .csproj in ${owner}/${repo}. Is it public?`);
}

const npmCache = new Map();

/** Runtime dependencies of the latest version of an npm package. */
export function npmDeps(name, fetchText = getText) {
  if (!npmCache.has(name)) {
    const url = `https://registry.npmjs.org/${name.replace("/", "%2F")}/latest`;
    npmCache.set(
      name,
      fetchText(url)
        .then((t) => Object.keys(JSON.parse(t).dependencies ?? {}))
        .catch((e) => {
          npmCache.delete(name);
          throw e;
        }),
    );
  }
  return npmCache.get(name);
}

/** An npm package as the tree's root. */
export async function loadNpmPackage(name, fetchText = getText) {
  try {
    const deps = await npmDeps(name, fetchText);
    return { ecosystem: "npm", name, deps: deps.map((d) => ({ name: d, dev: false })) };
  } catch {
    throw new Error(`Couldn't find "${name}" on npm.`);
  }
}
