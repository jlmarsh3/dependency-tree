import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGraph, summarize } from "../src/lib/graph.js";
import { APEX_Y, NESTLE, layoutTree, radiusFor, rng, surfaceRadius } from "../src/lib/layout.js";
import { isNpmName, packageUrl, parseManifest, parseRepoInput } from "../src/lib/manifest.js";
import { loadRepo } from "../src/lib/sources.js";

test("parseRepoInput understands the ways people paste a repo", () => {
  assert.deepEqual(parseRepoInput("expressjs/express"), { owner: "expressjs", repo: "express", ref: null, path: "" });
  assert.deepEqual(parseRepoInput("https://github.com/vitejs/vite/tree/main/packages/vite/"), { owner: "vitejs", repo: "vite", ref: "main", path: "packages/vite" });
  assert.equal(parseRepoInput("github.com/psf/requests.git").repo, "requests");
  assert.deepEqual(parseRepoInput("vitejs/vite/tree/main/packages/vite"), { owner: "vitejs", repo: "vite", ref: "main", path: "packages/vite" });
  assert.equal(parseRepoInput("react"), null);
  assert.equal(parseRepoInput("@types/node"), null);
  assert.ok(isNpmName("@types/node") && isNpmName("lodash.merge") && !isNpmName("not a package"));
});

test("parseManifest reads each supported format", () => {
  const npm = parseManifest("package.json", JSON.stringify({ name: "x", dependencies: { a: "1" }, devDependencies: { b: "1", a: "2" } }));
  assert.deepEqual(npm, { ecosystem: "npm", name: "x", deps: [{ name: "a", dev: false }, { name: "b", dev: true }] });

  const py = parseManifest("requirements.txt", "# web\nrequests[socks]>=2.0\n-r base.txt\nDjango==5.0 ; python_version>'3'\ngit+https://x/y\n");
  assert.deepEqual(py.deps.map((d) => d.name), ["requests", "Django"]);

  const go = parseManifest("go.mod", "module github.com/me/app\n\nrequire github.com/x/one v1.0.0\nrequire (\n\tgithub.com/y/two v0.2.0 // indirect\n)\n");
  assert.equal(go.name, "app");
  assert.deepEqual(go.deps.map((d) => d.name), ["github.com/y/two", "github.com/x/one"]);

  const net = parseManifest("Api.csproj", '<Project Sdk="x"><ItemGroup><PackageReference Include="Serilog" Version="3" /><PackageReference Version="1" Include="Dapper"/></ItemGroup></Project>');
  assert.deepEqual(net.deps.map((d) => d.name), ["Serilog", "Dapper"]);

  const pep = parseManifest("pyproject.toml", '[project]\nname = "req"\ndependencies = [\n  "charset_normalizer>=2,<4",\n  "idna>=2.5",\n]\n[project.optional-dependencies]\nsocks = ["PySocks"]\n');
  assert.deepEqual(pep, { ecosystem: "pypi", name: "req", deps: [{ name: "charset_normalizer", dev: false }, { name: "idna", dev: false }] });
  const poetry = parseManifest("pyproject.toml", '[tool.poetry]\nname = "app"\n[tool.poetry.dependencies]\npython = "^3.11"\nfastapi = "^0.1"\n[tool.poetry.group.dev.dependencies]\npytest = "*"\n');
  assert.deepEqual(poetry.deps, [{ name: "fastapi", dev: false }, { name: "pytest", dev: true }]);

  assert.throws(() => parseManifest("Gemfile", "gem 'rails'"), /Try a package.json/);
  assert.throws(() => parseManifest("package.json", "{nope"), /isn't valid JSON/);
  assert.equal(packageUrl("npm", "@types/node"), "https://www.npmjs.com/package/@types/node");
});

test("buildGraph grows breadth-first, counts shared dependents and respects limits", async () => {
  const registry = { a: ["c", "d"], b: ["c"], c: ["d"], d: [], dev1: ["c"] };
  const root = { name: "app", deps: [{ name: "a", dev: false }, { name: "b", dev: false }, { name: "dev1", dev: true }] };
  const g = await buildGraph(root, { fetchDeps: async (n) => registry[n] });
  const by = Object.fromEntries(g.nodes.map((n) => [n.name, n]));
  assert.equal(by.dev1, undefined, "dev deps are left out by default");
  assert.deepEqual(by.c.dependents, ["a", "b"]);
  assert.deepEqual(by.d.dependents, ["a", "c"]);
  assert.equal(by.c.depth, 2);
  assert.deepEqual(summarize(g), { found: 4, truncated: false, count: 4, direct: 2, depth: 2, mostShared: { name: "c", by: 2 } });

  const withDev = await buildGraph(root, { fetchDeps: async (n) => registry[n], includeDev: true });
  assert.ok(withDev.nodes.find((n) => n.name === "dev1").dev);

  const small = await buildGraph(root, { fetchDeps: async (n) => registry[n], maxNodes: 3 });
  assert.equal(small.nodes.length, 3);
  assert.ok(small.truncated);
  assert.equal(small.found, 4, "packages that didn't fit still count toward the total");

  // Slow and fast replies must not change which packages make the cut.
  const jittery = (n) => new Promise((res) => setTimeout(() => res(registry[n]), Math.random() * 20));
  const a1 = await buildGraph(root, { fetchDeps: jittery, maxNodes: 3 });
  const a2 = await buildGraph(root, { fetchDeps: jittery, maxNodes: 3 });
  assert.deepEqual(a1, a2);

  const flaky = await buildGraph(root, { fetchDeps: async (n) => (n === "a" ? Promise.reject(new Error("x")) : registry[n]) });
  assert.deepEqual(flaky.failed, ["a"]);

  const direct = await buildGraph(root, {});
  assert.equal(direct.nodes.length, 2);

  const toolsOnly = await buildGraph({ name: "t", deps: [{ name: "x", dev: true }] }, {});
  assert.equal(toolsOnly.nodes.length, 1, "a dev-only project still gets a tree");
});

test("layoutTree is deterministic, hangs ornaments on the branches and never overlaps", () => {
  const nodes = Array.from({ length: 160 }, (_, i) => ({ name: `p${i}`, depth: 1 + (i % 3), dependents: Array.from({ length: 1 + (i % 7 === 0 ? 9 : i % 3) }, (_, j) => `d${j}`) }));
  const one = layoutTree(nodes, "seed");
  assert.deepEqual(layoutTree(nodes, "seed"), one);
  assert.equal(one.placed.length + one.hidden.length, 160);
  assert.ok(one.placed.length >= 155, `placed ${one.placed.length}`);
  for (const p of one.placed) {
    const out = Math.hypot(p.x, p.z) - surfaceRadius(p.y);
    assert.ok(Math.abs(out - p.r * NESTLE) < 0.01, `${p.name} isn't on the branches`);
    assert.ok(p.y > 0.7 && p.y < APEX_Y, `${p.name} at y ${p.y}`);
  }
  for (let i = 0; i < one.placed.length; i++)
    for (let j = i + 1; j < one.placed.length; j++) {
      const a = one.placed[i];
      const b = one.placed[j];
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) >= a.r + b.r, `${a.name} overlaps ${b.name}`);
    }
  assert.ok(radiusFor(10, 30) > radiusFor(1, 30), "more dependents, bigger ornament");
  assert.equal(rng("x")(), rng("x")());
});

test("loadRepo tries the usual manifests and branches", async () => {
  const files = { "https://raw.githubusercontent.com/o/r/HEAD/requirements.txt": "flask\n" };
  const fetchText = async (url) => {
    if (files[url]) return files[url];
    throw Object.assign(new Error("404"), { status: 404 });
  };
  const got = await loadRepo({ owner: "o", repo: "r", ref: null, path: "" }, fetchText);
  assert.deepEqual(got, { ecosystem: "pypi", name: "r", deps: [{ name: "flask", dev: false }] });
  await assert.rejects(loadRepo({ owner: "o", repo: "none", ref: null, path: "" }, fetchText), /Couldn't find/);
  const limited = async () => {
    throw Object.assign(new Error("429"), { status: 429 });
  };
  await assert.rejects(loadRepo({ owner: "o", repo: "r", ref: null, path: "" }, limited), /limiting lookups/);
});
