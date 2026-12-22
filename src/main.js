// The page: read input, grow the graph, hand it to the 3D scene.
import { buildGraph, summarize } from "./lib/graph.js";
import { isNpmName, packageUrl, parseManifest, parseRepoInput } from "./lib/manifest.js";
import { loadNpmPackage, loadRepo, npmDeps } from "./lib/sources.js";
import { createTreeScene } from "./scene.js";

const $ = (s) => document.querySelector(s);
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
let current = null; // { label, graph, ecosystem, query }
let run = 0;

function status(text, isError = false) {
  const s = $("#status");
  s.textContent = text;
  s.hidden = !text;
  s.classList.toggle("error", isError);
}

// ---- The 3D scene (with a plain message if WebGL isn't available)

let tree = null;
try {
  tree = createTreeScene($("#scene"), { reducedMotion, onHover: showTip, onHint: flashHint });
  tree.onSelect((node) => {
    const url = packageUrl(current?.ecosystem, node.name);
    if (url) window.open(url, "_blank", "noopener");
  });
} catch (e) {
  console.error(e);
  $("#scene").classList.add("no-webgl");
}

let hintTimer = 0;
function flashHint(text) {
  const h = $(".hint");
  if (!h.dataset.base) h.dataset.base = h.textContent;
  h.textContent = text;
  h.classList.add("flash");
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => {
    h.textContent = h.dataset.base;
    h.classList.remove("flash");
  }, 1800);
}

function showTip(info) {
  const tip = $("#tip");
  if (!info) return (tip.hidden = true);
  const n = info.node;
  const by = n.dependents.filter((d) => d !== current?.graph.root);
  const level = n.depth === 1 ? "Direct dependency" : `Pulled in by ${by.slice(0, 2).join(", ")}${by.length > 2 ? ` and ${by.length - 2} more` : ""}`;
  const b = document.createElement("b");
  b.textContent = n.name;
  const s = document.createElement("span");
  s.textContent = `${level}${n.dev ? " (dev)" : ""}. ${n.dependents.length} ${n.dependents.length === 1 ? "package depends" : "packages depend"} on it. Click to zoom in, click again to open it.`;
  tip.replaceChildren(b, s);
  tip.hidden = false;
  if (info.x == null) return;
  const box = $(".stage").getBoundingClientRect();
  tip.style.left = `${Math.min(box.width - 270, Math.max(0, info.x - box.left + 16))}px`;
  tip.style.top = `${Math.max(0, info.y - box.top + 16)}px`;
}

function fillTable(graph) {
  const rows = $("#rows");
  rows.replaceChildren();
  for (const n of [...graph.nodes].sort((a, b) => b.dependents.length - a.dependents.length || a.name.localeCompare(b.name))) {
    const tr = document.createElement("tr");
    for (const v of [n.name + (n.dev ? " (dev)" : ""), n.depth, n.dependents.length]) {
      const td = document.createElement("td");
      td.textContent = v;
      tr.append(td);
    }
    rows.append(tr);
  }
}

function caption(graph, hidden) {
  const s = summarize(graph);
  const c = $("#caption");
  c.replaceChildren();
  if (!s.count) return (c.textContent = "No dependencies at all. A very minimalist tree. 🌲");
  const strong = (t) => Object.assign(document.createElement("strong"), { textContent: t });
  c.append(strong(`${s.count} ornaments`), ` · ${s.direct} direct · ${s.depth} ${s.depth === 1 ? "level" : "levels"} deep`);
  if (s.mostShared) c.append(" · most shared: ", strong(s.mostShared.name), ` (${s.mostShared.by} packages)`);
  if (s.truncated) c.append(` · ${s.found}+ packages found, so the tree shows the closest ${s.count}`);
  else if (hidden.length) c.append(` · ${hidden.length} didn't fit on the branches`);
  if (graph.failed.length) c.append(` · ${graph.failed.length} ${graph.failed.length === 1 ? "package" : "packages"} couldn't be looked up just now`);
}

// ---- Loading

async function grow(source, query) {
  const mine = ++run;
  $("#caption").textContent = "";
  status("Finding the manifest…");
  try {
    const root = await source();
    if (mine !== run) return;
    status("Growing… 0 packages");
    const graph = await buildGraph(root, {
      includeDev: $("#dev").checked,
      fetchDeps: root.ecosystem === "npm" ? (n) => npmDeps(n) : undefined,
      maxDepth: 3,
      maxNodes: 160,
      onProgress: (done) => mine === run && status(`Growing… ${done} packages checked`),
    });
    if (mine !== run) return;
    status("");
    current = { label: root.name, graph, ecosystem: root.ecosystem, query };
    const hidden = tree ? tree.show(graph, root.ecosystem, root.name) : [];
    tree?.resetView();
    caption(graph, hidden);
    fillTable(graph);
    if (!tree) status("Your browser can't show 3D here, but the full list is below.", true);
    if (query) history.replaceState(null, "", `?${new URLSearchParams({ q: query, ...($("#dev").checked ? { dev: 1 } : {}) })}`);
  } catch (e) {
    if (mine === run) status(e.message || "Something went wrong.", true);
  }
}

function growFromQuery(q) {
  const text = q.trim();
  if (!text) return;
  $("#q").value = text;
  const repo = parseRepoInput(text);
  if (repo) return grow(() => loadRepo(repo), text);
  if (isNpmName(text.toLowerCase())) return grow(() => loadNpmPackage(text.toLowerCase()), text);
  status("That doesn't look like a GitHub repo or an npm package name.", true);
}

$("#form").addEventListener("submit", (e) => {
  e.preventDefault();
  growFromQuery($("#q").value);
});
document.querySelectorAll(".samples button").forEach((b) => b.addEventListener("click", () => growFromQuery(b.dataset.q)));
$("#dev").addEventListener("change", () => current?.query && growFromQuery(current.query));
$("#reset").addEventListener("click", () => tree?.resetView());

// Drop a manifest file anywhere.
let dragDepth = 0;
addEventListener("dragenter", (e) => (e.preventDefault(), dragDepth++, document.body.classList.add("dragging")));
addEventListener("dragleave", () => --dragDepth <= 0 && ((dragDepth = 0), document.body.classList.remove("dragging")));
addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", async (e) => {
  e.preventDefault();
  dragDepth = 0;
  document.body.classList.remove("dragging");
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  if (file.size > 2_000_000) return status("That file is too big to be a manifest.", true);
  const text = await file.text();
  history.replaceState(null, "", location.pathname);
  grow(async () => parseManifest(file.name, text), null);
});

// ---- Sharing

$("#link").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    $("#link").textContent = "Link copied";
  } catch {
    $("#link").textContent = "Copy failed";
  }
  setTimeout(() => ($("#link").textContent = "Copy link"), 1800);
});

$("#png").addEventListener("click", async () => {
  if (!tree) return;
  const blob = await tree.snapshot("tree.joshmarsh.io");
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `${(current?.label || "tree").replace(/[^\w.-]+/g, "-")}-tree.png` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

// ---- Background snow on the page itself

(function snow() {
  const c = $("#snow");
  const ctx = c.getContext("2d");
  let flakes = [];
  const size = () => {
    c.width = innerWidth * devicePixelRatio;
    c.height = innerHeight * devicePixelRatio;
    flakes = Array.from({ length: Math.round(innerWidth / 14) }, () => ({ x: Math.random() * c.width, y: Math.random() * c.height, r: (Math.random() * 1.6 + 0.5) * devicePixelRatio, s: Math.random() * 0.5 + 0.25, w: Math.random() * 6.28 }));
  };
  size();
  addEventListener("resize", size);
  const tick = () => {
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    for (const f of flakes) {
      f.y += f.s * devicePixelRatio;
      f.w += 0.01;
      f.x += Math.sin(f.w) * 0.3;
      if (f.y > c.height) (f.y = -4), (f.x = Math.random() * c.width);
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, 6.283);
      ctx.fill();
    }
    if (!reducedMotion) requestAnimationFrame(tick);
  };
  tick();
})();

// ---- Start

const params = new URLSearchParams(location.search);
$("#dev").checked = params.get("dev") === "1";
growFromQuery(params.get("q") || "expressjs/express");
