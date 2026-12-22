// The 3D tree: three.js scene, orbit controls, ornaments, labels, hover and fly-to.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { APEX_Y, TIERS, layoutTree, rng, surfaceRadius } from "./lib/layout.js";

const COLORS = { 1: 0xd8342c, 2: 0xf0b429, 3: 0x3d8ff0, dev: 0xa77cf0 };
const LABEL_NEAR = 5.4; // names fade in once the camera is about this close to an ornament
const HOME = { target: new THREE.Vector3(0, 3.45, 0), camera: new THREE.Vector3(0, 4.4, 12.6) };

/** A soft round dot, used for snow and light glows. */
function dotTexture() {
  const c = Object.assign(document.createElement("canvas"), { width: 64, height: 64 });
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.35, "rgba(255,255,255,0.55)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A cone of branches with a ragged lower edge and a little noise, flat-shaded. */
function branchTier(baseY, tipY, radius, seed) {
  const rand = rng(seed);
  const height = tipY - baseY;
  const geo = new THREE.ConeGeometry(radius, height, 22, 5, true);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const t = (height / 2 - v.y) / height; // 0 at the tip, 1 at the base
    if (t > 0.02) {
      const jag = t > 0.98 ? (i % 2 ? -0.22 : 0.08) : 0; // points along the bottom edge
      const n = -rand() * 0.1 * t; // dents only inward, so branches never swallow an ornament
      v.x *= 1 + n;
      v.z *= 1 + n;
      v.y += jag + (rand() - 0.5) * 0.05 * t;
    }
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  geo.translate(0, baseY + height / 2, 0);
  return geo;
}

function starGeometry() {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 ? 0.17 : 0.4;
    s[i ? "lineTo" : "moveTo"](Math.cos(a) * r, Math.sin(a) * r);
  }
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 2 });
  geo.center();
  return geo;
}

export function createTreeScene(container, { onHover, onHint, reducedMotion = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  container.appendChild(renderer.domElement);
  renderer.domElement.tabIndex = 0;
  renderer.domElement.setAttribute("aria-label", "3D dependency tree. Drag or use the arrow keys to spin it, scroll or use plus and minus to zoom.");

  const labels = new CSS2DRenderer();
  labels.domElement.className = "labels";
  container.appendChild(labels.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x0b1630, 14, 30);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 80);
  camera.position.copy(HOME.camera);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(HOME.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.enablePan = false;
  controls.minDistance = 0.9;
  controls.maxDistance = 17;
  controls.minPolarAngle = 0.2;
  controls.maxPolarAngle = Math.PI / 2 + 0.08;
  controls.autoRotate = !reducedMotion;
  controls.autoRotateSpeed = 0.7;
  // The scroll wheel scrolls the page until you click the tree, so a tall canvas never traps you.
  controls.enableZoom = false;
  controls.update();

  // Lights: cool sky, warm key light, a glow from the star.
  scene.add(new THREE.HemisphereLight(0xbcd2ff, 0x1d2a20, 0.9));
  const key = new THREE.DirectionalLight(0xfff1dc, 1.6);
  key.position.set(5, 9, 6);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x8fb4ff, 0.6);
  rim.position.set(-6, 4, -5);
  scene.add(rim);
  const starLight = new THREE.PointLight(0xffd27a, 6, 6, 1.6);
  starLight.position.set(0, APEX_Y + 0.1, 0.4);
  scene.add(starLight);

  const dot = dotTexture();

  // Ground: snow that fades out at the edge.
  const snowTex = (() => {
    const c = Object.assign(document.createElement("canvas"), { width: 256, height: 256 });
    const g = c.getContext("2d");
    const grad = g.createRadialGradient(128, 128, 20, 128, 128, 128);
    grad.addColorStop(0, "rgba(236,242,252,1)");
    grad.addColorStop(0.6, "rgba(214,226,246,0.9)");
    grad.addColorStop(1, "rgba(214,226,246,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const ground = new THREE.Mesh(new THREE.CircleGeometry(4.6, 64), new THREE.MeshStandardMaterial({ map: snowTex, color: 0xb8c6e0, transparent: true, opacity: 0.7, roughness: 1, depthWrite: false, envMapIntensity: 0.2 }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  // Trunk, branches, presents, star.
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.36, 0.95, 16), new THREE.MeshStandardMaterial({ color: 0x6b4226, roughness: 0.9 }));
  trunk.position.y = 0.47;
  scene.add(trunk);
  const needles = new THREE.MeshStandardMaterial({ color: 0x175c37, roughness: 0.9, flatShading: true, side: THREE.DoubleSide, envMapIntensity: 0.25 });
  const treeMeshes = TIERS.map(([b, t, r], i) => {
    const m = new THREE.Mesh(branchTier(b, t, r, `tier${i}`), needles);
    scene.add(m);
    return m;
  });
  const presents = [
    [1.55, 0.6, 0.55, 0xc0392b, 0xf4d03f, 0.4],
    [-1.4, 1.1, 0.45, 0x2e86c1, 0xecf0f1, -0.5],
    [0.3, 1.75, 0.38, 0xf0b429, 0xc0392b, 1.1],
  ];
  for (const [x, z, s, color, ribbon, rot] of presents) {
    const box = new THREE.Group();
    box.add(new THREE.Mesh(new THREE.BoxGeometry(s, s * 0.8, s), new THREE.MeshStandardMaterial({ color, roughness: 0.5 })));
    const rib = new THREE.MeshStandardMaterial({ color: ribbon, roughness: 0.35, metalness: 0.3 });
    box.add(new THREE.Mesh(new THREE.BoxGeometry(s * 1.02, s * 0.82, s * 0.16), rib));
    box.add(new THREE.Mesh(new THREE.BoxGeometry(s * 0.16, s * 0.82, s * 1.02), rib));
    box.position.set(x, s * 0.4, z);
    box.rotation.y = rot;
    scene.add(box);
  }
  const star = new THREE.Mesh(starGeometry(), new THREE.MeshStandardMaterial({ color: 0xffcf4a, emissive: 0xffb81c, emissiveIntensity: 1.1, metalness: 0.6, roughness: 0.25 }));
  star.position.set(0, APEX_Y + 0.28, 0);
  scene.add(star);
  const starGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: 0xffd27a, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }));
  starGlow.scale.set(2.2, 2.2, 1);
  starGlow.position.copy(star.position);
  scene.add(starGlow);
  const title = document.createElement("div");
  title.className = "tree-title";
  const titleObj = new CSS2DObject(title);
  titleObj.position.set(0, APEX_Y + 0.95, 0);
  scene.add(titleObj);

  // A string of lights spiralling down the outside of the branches.
  const LIGHTS = 120;
  const lightPos = new Float32Array(LIGHTS * 3);
  const lightCol = new Float32Array(LIGHTS * 3);
  const palette = [new THREE.Color(0xfff1a8), new THREE.Color(0xffb3c7), new THREE.Color(0xa8f0ff)];
  const lightBase = [];
  const lr = rng("lights");
  for (let i = 0; i < LIGHTS; i++) {
    const t = i / LIGHTS;
    const y = 5.7 - t * 4.8;
    const a = t * Math.PI * 2 * 6.5;
    const d = surfaceRadius(y) + 0.06;
    lightPos.set([Math.cos(a) * d, y, Math.sin(a) * d], i * 3);
    const c = palette[i % 3];
    lightBase.push({ c, phase: lr() * Math.PI * 2, speed: 1.2 + lr() * 1.6 });
    lightCol.set([c.r, c.g, c.b], i * 3);
  }
  const lightGeo = new THREE.BufferGeometry();
  lightGeo.setAttribute("position", new THREE.BufferAttribute(lightPos, 3));
  lightGeo.setAttribute("color", new THREE.BufferAttribute(lightCol, 3));
  const lights = new THREE.Points(lightGeo, new THREE.PointsMaterial({ size: 0.32, map: dot, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(lights);

  // Gentle snowfall around the tree.
  const FLAKES = reducedMotion ? 0 : 260;
  const flakePos = new Float32Array(FLAKES * 3);
  const fr = rng("snow");
  for (let i = 0; i < FLAKES; i++) flakePos.set([(fr() - 0.5) * 14, fr() * 10, (fr() - 0.5) * 14], i * 3);
  const flakeGeo = new THREE.BufferGeometry();
  flakeGeo.setAttribute("position", new THREE.BufferAttribute(flakePos, 3));
  const snow = new THREE.Points(flakeGeo, new THREE.PointsMaterial({ size: 0.09, map: dot, color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false }));
  scene.add(snow);

  // ---- Ornaments
  const ornaments = new THREE.Group();
  scene.add(ornaments);
  const sphere = new THREE.SphereGeometry(1, 32, 22);
  const capGeo = new THREE.CylinderGeometry(0.22, 0.26, 0.24, 12);
  const capMat = new THREE.MeshStandardMaterial({ color: 0xd9dee8, metalness: 0.9, roughness: 0.3 });
  const mats = Object.fromEntries(
    Object.entries(COLORS).map(([k, c]) => [k, new THREE.MeshPhysicalMaterial({ color: c, metalness: 0.45, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.06 })]),
  );
  // Hovered ornaments keep their colour and glow.
  const glow = Object.fromEntries(
    Object.entries(mats).map(([k, m]) => {
      const g = m.clone();
      g.emissive = new THREE.Color(COLORS[k]);
      g.emissiveIntensity = 0.55;
      return [k, g];
    }),
  );
  let items = []; // { node, group, ball, label, pos, normal, r, grow }
  let garlands = null;
  let hovered = null;
  let focused = null;
  let current = null;

  function clearOrnaments() {
    for (const it of items) it.label.element.remove();
    ornaments.clear();
    items = [];
    clearGarlands();
  }

  function show(graph, ecosystem, label) {
    clearOrnaments();
    current = { graph, ecosystem };
    const name = document.createElement("b");
    name.textContent = label.length > 34 ? `${label.slice(0, 33)}…` : label;
    const count = document.createElement("span");
    const shown = graph.nodes.length;
    count.textContent = graph.truncated
      ? `${graph.found}+ packages · showing the closest ${shown}`
      : `${shown} ${shown === 1 ? "package" : "packages"}`;
    title.replaceChildren(name, count);
    const byName = new Map(graph.nodes.map((n) => [n.name, n]));
    const { placed, hidden } = layoutTree(graph.nodes, label);
    placed
      .slice()
      .sort((a, b) => b.y - a.y)
      .forEach((p, i) => {
        const node = byName.get(p.name);
        const group = new THREE.Group();
        group.position.set(p.x, p.y, p.z);
        const ball = new THREE.Mesh(sphere, mats[node.dev ? "dev" : Math.min(3, node.depth)]);
        ball.scale.setScalar(p.r);
        ball.userData.item = null;
        const cap = new THREE.Mesh(capGeo, capMat);
        cap.scale.setScalar(p.r);
        cap.position.y = p.r * 1.02;
        group.add(ball, cap);
        const el = document.createElement("div");
        el.className = "orn-label";
        el.textContent = node.name;
        const labelObj = new CSS2DObject(el);
        labelObj.position.set(0, -p.r - 0.06, 0);
        labelObj.center.set(0.5, 0);
        group.add(labelObj);
        ornaments.add(group);
        const it = {
          node,
          group,
          ball,
          baseMat: ball.material,
          label: labelObj,
          pos: group.position.clone(),
          normal: new THREE.Vector3(p.x, 0, p.z).normalize(),
          r: p.r,
          grow: reducedMotion ? 1 : -i * 0.018,
        };
        ball.userData.item = it;
        if (!reducedMotion) group.scale.setScalar(0.001);
        items.push(it);
      });
    return hidden;
  }

  // ---- Hover, garlands, fly-to
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let pointerInside = false;
  let downAt = null;

  function pick(ev) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects([...items.map((i) => i.ball), ...treeMeshes], false)[0];
    return hit?.object.userData.item ?? null;
  }

  function clearGarlands() {
    if (!garlands) return;
    garlands.traverse((o) => o.geometry?.dispose());
    scene.remove(garlands);
    garlands = null;
  }

  const garlandMat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.85 });
  function setHover(it, ev) {
    if (it === hovered) return onHover?.(it ? { node: it.node, x: ev?.clientX, y: ev?.clientY } : null);
    if (hovered) {
      hovered.ball.material = hovered.baseMat;
      hovered.label.element.classList.remove("on");
    }
    clearGarlands();
    hovered = it;
    renderer.domElement.style.cursor = it ? "pointer" : "grab";
    if (it) {
      it.ball.material = glow[it.node.dev ? "dev" : Math.min(3, it.node.depth)];
      it.label.element.classList.add("on");
      const byName = new Map(items.map((x) => [x.node.name, x]));
      garlands = new THREE.Group();
      for (const other of [...it.node.deps, ...it.node.dependents]) {
        const o = byName.get(other);
        if (!o) continue;
        const mid = it.pos.clone().add(o.pos).multiplyScalar(0.5);
        mid.add(new THREE.Vector3(mid.x, 0, mid.z).normalize().multiplyScalar(0.5));
        mid.y -= 0.25;
        const curve = new THREE.QuadraticBezierCurve3(it.pos, mid, o.pos);
        garlands.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.01, 5, false), garlandMat));
      }
      scene.add(garlands);
    }
    onHover?.(it ? { node: it.node, x: ev?.clientX, y: ev?.clientY } : null);
  }

  let fly = null; // { fromT, toT, fromC, toC, t }
  function flyTo(target, cam) {
    fly = { fromT: controls.target.clone(), toT: target, fromC: camera.position.clone(), toC: cam, t: 0 };
    controls.autoRotate = false;
  }
  function focus(it) {
    focused = it;
    const cam = it.pos.clone().add(it.normal.clone().multiplyScalar(2.4 + it.r * 3)).add(new THREE.Vector3(0, 0.35, 0));
    flyTo(it.pos.clone(), cam);
  }
  function resetView() {
    focused = null;
    flyTo(HOME.target.clone(), HOME.camera.clone());
    resumeLater();
  }

  let resumeTimer = 0;
  function resumeLater() {
    clearTimeout(resumeTimer);
    if (reducedMotion) return;
    resumeTimer = setTimeout(() => !focused && !fly && (controls.autoRotate = true), 6000);
  }
  controls.addEventListener("start", () => {
    controls.autoRotate = false;
    fly = null;
    clearTimeout(resumeTimer);
  });
  controls.addEventListener("end", resumeLater);

  const el = renderer.domElement;
  el.style.cursor = "grab";
  el.addEventListener("pointermove", (ev) => {
    pointerInside = true;
    if (ev.pointerType === "mouse" && !ev.buttons) setHover(pick(ev), ev);
  });
  el.addEventListener("pointerleave", () => {
    pointerInside = false;
    setHover(null);
  });
  el.addEventListener("pointerdown", (ev) => {
    downAt = { x: ev.clientX, y: ev.clientY, t: performance.now() };
    setZoom(true);
  });
  el.addEventListener("focus", () => setZoom(true));
  el.addEventListener("blur", () => setZoom(false));
  el.addEventListener("pointerleave", (ev) => ev.pointerType === "mouse" && setZoom(false));
  el.addEventListener("wheel", () => !controls.enableZoom && onHint?.("Click the tree first, then scroll to zoom"), { passive: true });
  el.addEventListener("pointerup", (ev) => {
    if (!downAt || Math.hypot(ev.clientX - downAt.x, ev.clientY - downAt.y) > 6 || performance.now() - downAt.t > 500) return;
    const it = pick(ev);
    if (!it) return;
    setHover(it, ev);
    if (focused === it && camera.position.distanceTo(it.pos) < 4.2) onSelect(it);
    else focus(it);
  });
  el.addEventListener("keydown", (ev) => {
    const off = camera.position.clone().sub(controls.target);
    const sph = new THREE.Spherical().setFromVector3(off);
    const k = ev.key;
    if (k === "ArrowLeft" || k === "ArrowRight") sph.theta += (k === "ArrowLeft" ? -1 : 1) * 0.18;
    else if (k === "ArrowUp" || k === "ArrowDown") sph.phi = THREE.MathUtils.clamp(sph.phi + (k === "ArrowUp" ? -0.12 : 0.12), controls.minPolarAngle, controls.maxPolarAngle);
    else if (k === "+" || k === "=" || k === "-" || k === "_") sph.radius = THREE.MathUtils.clamp(sph.radius * (k === "-" || k === "_" ? 1.15 : 0.87), controls.minDistance, controls.maxDistance);
    else if (k === "0" || k === "Home") return resetView();
    else return;
    ev.preventDefault();
    controls.autoRotate = false;
    camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(sph));
    resumeLater();
  });

  function setZoom(on) {
    controls.enableZoom = on;
    container.classList.toggle("zoom-on", on);
  }

  let selectHandler = null;
  function onSelect(it) {
    selectHandler?.(it.node);
  }

  // ---- Size and loop
  function resize() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    renderer.setSize(w, h, false);
    labels.setSize(w, h);
    camera.aspect = w / h;
    // Narrow screens: step back so the whole tree fits.
    camera.fov = w / h < 0.8 ? 52 : 38;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(container);
  resize();

  const clock = new THREE.Clock();
  const tmp = new THREE.Vector3();
  const toCam = new THREE.Vector3();
  let visible = true;
  new IntersectionObserver(([e]) => (visible = e.isIntersecting)).observe(container);

  function frame() {
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;
    if (!visible) return;

    if (fly) {
      fly.t = Math.min(1, fly.t + dt / 0.9);
      const e = fly.t < 0.5 ? 4 * fly.t ** 3 : 1 - (-2 * fly.t + 2) ** 3 / 2;
      controls.target.lerpVectors(fly.fromT, fly.toT, e);
      camera.position.lerpVectors(fly.fromC, fly.toC, e);
      if (fly.t >= 1) fly = null;
    }
    controls.update(dt);

    // Ornaments pop in one after another.
    for (const it of items) {
      if (it.grow < 1) {
        it.grow += dt * 2.6;
        const g = Math.max(0, Math.min(1, it.grow));
        const s = g < 1 ? 1 - Math.pow(1 - g, 3) * Math.cos(g * 6) : 1;
        it.group.scale.setScalar(Math.max(0.001, s));
      }
    }

    // Labels fade in once an ornament is close enough to read, and only on the side facing you.
    for (const it of items) {
      tmp.copy(it.pos);
      const dist = tmp.distanceTo(camera.position);
      toCam.subVectors(camera.position, it.pos).normalize();
      const facing = it.normal.dot(toCam);
      const o = it === hovered ? 1 : facing < 0.05 ? 0 : THREE.MathUtils.clamp((LABEL_NEAR - dist) / 1.1, 0, 1) * Math.min(1, facing * 3);
      const style = it.label.element.style;
      const val = o.toFixed(2);
      if (style.opacity !== val) style.opacity = val;
      it.label.visible = o > 0.01;
    }

    if (!reducedMotion) {
      const col = lightGeo.attributes.color;
      for (let i = 0; i < LIGHTS; i++) {
        const b = lightBase[i];
        const k = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * b.speed + b.phase));
        col.setXYZ(i, b.c.r * k, b.c.g * k, b.c.b * k);
      }
      col.needsUpdate = true;
      const fp = flakeGeo.attributes.position;
      for (let i = 0; i < FLAKES; i++) {
        let y = fp.getY(i) - dt * (0.35 + (i % 5) * 0.06);
        if (y < 0) y += 10;
        fp.setY(i, y);
        fp.setX(i, fp.getX(i) + Math.sin(t * 0.6 + i) * dt * 0.06);
      }
      fp.needsUpdate = true;
      star.rotation.y = Math.sin(t * 0.8) * 0.35;
      starGlow.material.opacity = 0.6 + Math.sin(t * 2.2) * 0.12;
    }

    renderer.render(scene, camera);
    labels.render(scene, camera);
  }
  renderer.setAnimationLoop(frame);

  /** A still image of the current view on a night-sky background, for sharing. */
  async function snapshot(caption) {
    renderer.render(scene, camera);
    const src = renderer.domElement;
    const W = 1600;
    const H = 1800;
    const c = Object.assign(document.createElement("canvas"), { width: W, height: H });
    const g = c.getContext("2d");
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#070d1f");
    bg.addColorStop(1, "#14244a");
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    const scale = Math.max(W / src.width, (H - 160) / src.height);
    const dw = src.width * scale;
    const dh = src.height * scale;
    g.drawImage(src, (W - dw) / 2, 160 + (H - 160 - dh) / 2, dw, dh);
    g.fillStyle = "#eef2fb";
    g.font = "700 64px system-ui, sans-serif";
    g.textAlign = "center";
    g.fillText(title.querySelector("b")?.textContent ?? "", W / 2, 96);
    g.fillStyle = "#f5c542";
    g.font = "600 30px system-ui, sans-serif";
    g.fillText(title.querySelector("span")?.textContent ?? "", W / 2, 140);
    g.fillStyle = "#9fb0d4";
    g.font = "28px system-ui, sans-serif";
    g.textAlign = "right";
    g.fillText(caption, W - 36, H - 32);
    return new Promise((res) => c.toBlob(res, "image/png"));
  }

  return {
    show,
    resetView,
    snapshot,
    onSelect: (fn) => (selectHandler = fn),
    get focused() {
      return !!focused;
    },
  };
}
