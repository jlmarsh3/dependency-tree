// Reading what the visitor typed or dropped: a GitHub repo, an npm package name, or a manifest file.

/**
 * Parse "owner/repo", "github.com/owner/repo", "https://github.com/owner/repo/tree/branch/sub/dir".
 * Returns { owner, repo, ref, path } or null when the text is not a GitHub repo.
 */
export function parseRepoInput(text) {
  const s = String(text ?? "").trim();
  if (!s) return null;
  const url = s.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s]+)\/([^/\s#?]+)(?:\/tree\/([^/\s#?]+)(?:\/([^#?\s]*))?)?/i);
  if (url) {
    return { owner: url[1], repo: url[2].replace(/\.git$/i, ""), ref: url[3] ?? null, path: (url[4] ?? "").replace(/\/+$/, "") };
  }
  const short = s.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:\/tree\/([^/\s#?]+)(?:\/([^#?\s]*))?)?\/?$/);
  if (short && !s.startsWith("@")) {
    return { owner: short[1], repo: short[2].replace(/\.git$/i, ""), ref: short[3] ?? null, path: (short[4] ?? "").replace(/\/+$/, "") };
  }
  return null;
}

/** An npm package name like "react" or "@types/node". */
export function isNpmName(text) {
  return /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/.test(String(text ?? "").trim());
}

const uniq = (deps) => {
  const seen = new Map();
  for (const d of deps) if (d.name && !seen.has(d.name.toLowerCase())) seen.set(d.name.toLowerCase(), d);
  return [...seen.values()];
};

/**
 * Turn a manifest file into { ecosystem, name, deps: [{ name, dev }] }.
 * Supports package.json, requirements.txt, go.mod and .csproj. Throws with a friendly message otherwise.
 */
export function parseManifest(filename, text) {
  const f = String(filename ?? "").toLowerCase();
  const body = String(text ?? "");

  if (f.endsWith("package.json") || (!f && body.trim().startsWith("{"))) {
    let pkg;
    try {
      pkg = JSON.parse(body);
    } catch {
      throw new Error("That package.json isn't valid JSON.");
    }
    const deps = [
      ...Object.keys(pkg.dependencies ?? {}).map((name) => ({ name, dev: false })),
      ...Object.keys(pkg.devDependencies ?? {}).map((name) => ({ name, dev: true })),
    ];
    return { ecosystem: "npm", name: pkg.name || "package.json", deps: uniq(deps) };
  }

  if (f.endsWith("pyproject.toml")) {
    // Just enough TOML: [project] dependencies (PEP 621) and Poetry's dependency tables.
    const sections = {};
    let cur = "";
    for (const line of body.split(/\r?\n/)) {
      const head = line.match(/^\s*\[([^\]]+)\]\s*$/);
      if (head) sections[(cur = head[1].trim())] = "";
      else sections[cur] = (sections[cur] ?? "") + line + "\n";
    }
    const pyName = (spec) => spec.match(/^\s*([A-Za-z0-9][A-Za-z0-9._-]*)/)?.[1];
    const deps = [];
    const arr = (sections.project ?? "").match(/^dependencies\s*=\s*\[([\s\S]*?)\]/m)?.[1] ?? "";
    for (const s of arr.matchAll(/["']([^"']+)["']/g)) deps.push({ name: pyName(s[1]), dev: false });
    const poetry = (key, dev) => {
      for (const l of (sections[key] ?? "").split("\n")) {
        const name = l.match(/^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*=/)?.[1];
        if (name && name.toLowerCase() !== "python") deps.push({ name, dev });
      }
    };
    poetry("tool.poetry.dependencies", false);
    poetry("tool.poetry.group.dev.dependencies", true);
    poetry("tool.poetry.dev-dependencies", true);
    const name = (sections.project ?? sections["tool.poetry"] ?? "").match(/^name\s*=\s*["']([^"']+)["']/m)?.[1] ?? "pyproject.toml";
    return { ecosystem: "pypi", name, deps: uniq(deps.filter((d) => d.name)) };
  }

  if (f.endsWith(".txt") || f.includes("requirements")) {
    const deps = body
      .split(/\r?\n/)
      .map((l) => l.replace(/#.*/, "").trim())
      .filter((l) => l && !l.startsWith("-") && !/^(?:git\+|https?:)/.test(l))
      .map((l) => l.match(/^([A-Za-z0-9][A-Za-z0-9._-]*)/)?.[1])
      .filter(Boolean)
      .map((name) => ({ name, dev: false }));
    return { ecosystem: "pypi", name: "requirements.txt", deps: uniq(deps) };
  }

  if (f.endsWith("go.mod")) {
    const module = body.match(/^module\s+(\S+)/m)?.[1] ?? "go.mod";
    const deps = [];
    const block = /require\s*\(([\s\S]*?)\)/g;
    let m;
    while ((m = block.exec(body))) {
      for (const line of m[1].split(/\r?\n/)) {
        const name = line.trim().match(/^(\S+)\s+v\S+/)?.[1];
        if (name) deps.push({ name, dev: false });
      }
    }
    for (const line of body.matchAll(/^require\s+(\S+)\s+v\S+/gm)) deps.push({ name: line[1], dev: false });
    return { ecosystem: "go", name: module.split("/").pop(), deps: uniq(deps) };
  }

  if (f.endsWith(".csproj") || f.endsWith(".fsproj") || /<Project[\s>]/.test(body)) {
    const deps = [...body.matchAll(/<PackageReference\s+[^>]*Include\s*=\s*"([^"]+)"/gi)].map((x) => ({ name: x[1], dev: false }));
    return { ecosystem: "nuget", name: (f.split("/").pop() || "project").replace(/\.(cs|fs)proj$/, ""), deps: uniq(deps) };
  }

  throw new Error("Try a package.json, pyproject.toml, requirements.txt, go.mod or .csproj file.");
}

/** Where a package's public page lives, for the ornament click-through. */
export function packageUrl(ecosystem, name) {
  const n = encodeURIComponent(name).replace(/%40/g, "@").replace(/%2F/g, "/");
  return {
    npm: `https://www.npmjs.com/package/${n}`,
    pypi: `https://pypi.org/project/${n}/`,
    go: `https://pkg.go.dev/${n}`,
    nuget: `https://www.nuget.org/packages/${n}`,
  }[ecosystem] ?? null;
}
