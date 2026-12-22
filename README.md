# Your code, as a Christmas tree 🎄

Paste a public GitHub repo or an npm package and its dependencies grow into a 3D Christmas tree you can spin and zoom.
Every ornament is a package; the more of the tree that depends on it, the bigger it hangs. Zoom in close and the
ornaments show their names.

**Live:** https://tree.joshmarsh.io

## What it does

- Reads the project's manifest straight from GitHub: `package.json`, `pyproject.toml`, `requirements.txt`, `go.mod` or a `.csproj`.
  You can also drop one of those files onto the page.
- For npm projects, asks the public npm registry what each package depends on, three levels deep (capped at 160 packages).
  Python, Go and .NET projects show direct dependencies.
- Colours ornaments by how deep they sit, sizes them by how many packages in the tree depend on them,
  and draws garlands between a package and its dependencies when you hover it. Click an ornament to fly to it,
  click again to open its package page.
- Big projects are trimmed to the closest 160 packages, and the star says how many were found
  (for example "497+ packages · showing the closest 160"). The cut is deterministic, so a shared link always grows the same tree.
- Exports the tree as a PNG and makes a shareable link (`?q=owner/repo`).

## How it's built

- **One dependency:** [three.js](https://threejs.org), vendored in `vendor/three` and loaded through an import map.
  Otherwise plain HTML, CSS and JavaScript modules: no framework, no bundler, no build step.
  Grow this repo's own tree and you get a single ornament.
- **No server, no keys.** Everything runs in the visitor's browser against public endpoints
  (`raw.githubusercontent.com` and `registry.npmjs.org`). Nothing is stored or sent anywhere else.
  Rate limits apply per visitor, and the page says so plainly if one is hit.
- **Deterministic layout.** A seeded random generator places the ornaments, so the same repo always grows the same tree.
- **Tested** with Node's built-in test runner: `npm test`.

```
index.html, style.css      the page
src/main.js                input, caption, list view, sharing
src/scene.js               the three.js scene: tree, ornaments, labels, controls, snapshot
src/lib/manifest.js        parsing repo links and manifest files
src/lib/graph.js           growing the dependency graph breadth-first
src/lib/layout.js          hanging ornaments on the branches in 3D without overlaps
src/lib/sources.js         GitHub and npm lookups
test/                      unit tests
vendor/three/              three.js r188 (MIT) and three add-ons
```

Run it locally with any static file server, for example `npm start` (Python's `http.server` on port 3200).

## Built with Claude

Designed and built with [Claude Code](https://claude.com/claude-code): I describe what I want, an AI agent plans it,
writes the code and tests, and I review, steer and ship.

Merry Christmas and happy holidays. – [Josh Marsh](https://joshmarsh.io)

## License

MIT
