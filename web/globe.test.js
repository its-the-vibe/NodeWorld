import test from "node:test";
import assert from "node:assert/strict";
import { geoContains } from "d3-geo";
import { feature } from "topojson-client";
import landAtlas from "world-atlas/land-110m.json" with { type: "json" };
import { arcPoint, coordinatesToVector, createGlobe, landProjection, projectVector, validCoordinates } from "./globe.js";

test("coordinates must be finite numbers within geographic bounds", () => {
  for (const meta of [{ lat: 0, lon: 0 }, { lat: -90, lon: 180 }, { lat: 90, lon: -180 }]) {
    assert.equal(validCoordinates(meta), true);
  }
  for (const meta of [null, {}, { lat: "0", lon: 0 }, { lat: 0, lon: null },
    { lat: NaN, lon: 0 }, { lat: 0, lon: Infinity }, { lat: 90.01, lon: 0 },
    { lat: 0, lon: -180.01 }]) {
    assert.equal(validCoordinates(meta), false);
  }
});

test("projection and great-circle interpolation are stable at difficult endpoints", () => {
  const front = coordinatesToVector(0, 0);
  const back = coordinatesToVector(0, 180);
  assert.ok(projectVector(front, 0, 0).z > 0.999);
  assert.ok(projectVector(back, 0, 0).z < -0.999);
  assert.ok(projectVector(front, Math.PI, 0).z < -0.999);
  for (const end of [front, back, coordinatesToVector(45, 80)]) {
    for (const t of [0, 0.5, 1]) {
      const p = arcPoint(front, end, t);
      assert.ok(p.every(Number.isFinite));
      assert.ok(Math.abs(Math.hypot(...p) - 1) < 1e-10);
      if (t === 1) assert.ok(Math.hypot(...p.map((v, i) => v - end[i])) < 1e-8);
    }
  }
});

test("land geometry covers continents and projects in alignment with globe coordinates", () => {
  const land = feature(landAtlas, landAtlas.objects.land);
  for (const point of [[2.35, 48.86], [-100, 40], [135, -25], [25, 0], [100, 50], [0, -85]]) {
    assert.ok(geoContains(land, point), `${point} should be on land`);
  }
  assert.equal(geoContains(land, [-140, 0]), false);
  for (const [yaw, pitch] of [[0, 0], [0, -0.35], [1.1, 0.6], [-2.7, -1.2]]) {
    const projection = landProjection(yaw, pitch, 168, 400, 400);
    for (const [lon, lat] of [[0, 0], [30, 45], [-170, -60]]) {
      const expected = projectVector(coordinatesToVector(lat, lon), yaw, pitch);
      const actual = projection([lon, lat]);
      assert.ok(Math.abs(actual[0] - (200 + 168 * expected.x)) < 1e-8);
      assert.ok(Math.abs(actual[1] - (200 - 168 * expected.y)) < 1e-8);
    }
  }
});

function fixture() {
  let now = 0;
  let nextFrame = 0;
  const frames = new Map();
  const listeners = new Map();
  const windowListeners = new Map();
  const text = [];
  const circles = [];
  const fills = [];
  const paths = [];
  let disconnects = 0;
  const ctx = {
    setTransform() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
    fill(path) { fills.push({ style: this.fillStyle, path }); },
    createRadialGradient() { return { addColorStop() {} }; },
    arc(x, y, radius) { circles.push({ x, y, radius }); },
    fillText(value) { text.push(value); },
  };
  const win = {
    devicePixelRatio: 2,
    Path2D: class {
      constructor(path) { this.path = path; paths.push(this); }
    },
    performance: { now: () => now },
    requestAnimationFrame(fn) { const id = ++nextFrame; frames.set(id, fn); return id; },
    cancelAnimationFrame(id) { frames.delete(id); },
    addEventListener(type, fn) { windowListeners.set(type, fn); },
    removeEventListener(type) { windowListeners.delete(type); },
    ResizeObserver: class {
      observe() {}
      disconnect() { disconnects++; }
    },
  };
  const canvas = {
    ownerDocument: { defaultView: win },
    style: { touchAction: "pan-y" },
    width: 0, height: 0,
    getContext: () => ctx,
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 400, height: 400 }),
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type) { listeners.delete(type); },
  };
  const tooltip = { style: {}, textContent: "" };
  return {
    canvas, tooltip, listeners, windowListeners, text, circles, fills, paths, frames,
    disconnects: () => disconnects,
    tick(time) {
      now = time;
      text.length = 0;
      circles.length = 0;
      fills.length = 0;
      const [id, fn] = frames.entries().next().value;
      frames.delete(id);
      fn(time);
    },
  };
}

test("land overlay is shown by default, optional, and follows rotation and zoom", () => {
  const f = fixture();
  const globe = createGlobe(f.canvas, f.tooltip);
  f.tick(0);
  assert.equal(f.paths.length, 1);
  assert.ok(f.paths[0].path.length > 1000);
  assert.ok(f.fills.some(fill => fill.style === "#47766c" && fill.path === f.paths[0]));
  globe.setShowLand(false);
  f.tick(1);
  assert.ok(!f.fills.some(fill => fill.style === "#47766c"));
  globe.setShowLand(true);
  f.tick(2);
  assert.equal(f.paths.length, 1);
  assert.ok(f.fills.some(fill => fill.style === "#47766c" && fill.path === f.paths[0]));
  f.listeners.get("pointerdown")({ button: 0, pointerId: 1, clientX: 100, clientY: 100 });
  f.listeners.get("pointermove")({ pointerId: 1, clientX: 150, clientY: 120 });
  f.listeners.get("pointerup")({ pointerId: 1 });
  f.tick(3);
  assert.equal(f.paths.length, 2);
  assert.notEqual(f.paths[1].path, f.paths[0].path);
  f.listeners.get("wheel")({ deltaY: -100, preventDefault() {} });
  f.tick(4);
  assert.equal(f.paths.length, 3);
  globe.setShowLand(false);
  f.tick(5);
  assert.ok(!f.fills.some(fill => fill.style === "#47766c"));
  globe.destroy();
});

test("graph updates retain flights, clearFlights resets them, and invalid nodes never draw", () => {
  const f = fixture();
  const globe = createGlobe(f.canvas, f.tooltip);
  const nodes = [
    { id: "a", label: "A", kind: "source", level: 1, meta: { lat: 0, lon: 0 } },
    { id: "b", label: "B", kind: "sink", level: 2, meta: { lat: 0, lon: 20 } },
    { id: "bad", meta: { lat: "0", lon: 0 } },
    { id: "back", meta: { lat: 0, lon: 180 } },
  ];
  const links = [{ from: "a", to: "b" }, { from: "a", to: "bad" }];
  globe.setGraph(nodes, links);
  assert.equal(f.canvas.width, 800);
  assert.equal(f.canvas.height, 800);
  globe.addFlight({ from: "a", to: "bad", amount: 99 });
  globe.addFlight({ from: "a", to: "b", amount: 0 });
  globe.setGraph(nodes.map(node => ({ ...node, level: 9 })), links);
  f.tick(100);
  assert.deepEqual(f.text, ["0"]);
  // One globe, one flight marker, and two front-facing city markers.
  assert.equal(f.circles.length, 4);
  globe.setGraph([], []);
  f.tick(150);
  assert.deepEqual(f.text, ["0"]);
  globe.clearFlights();
  f.tick(200);
  assert.deepEqual(f.text, []);
  globe.setGraph(nodes, links);
  for (let i = 0; i < 251; i++) globe.addFlight({ from: "a", to: "b", amount: i });
  f.tick(210);
  assert.equal(f.text.length, 251);
  globe.clearFlights();
  globe.setGraph(nodes, links);
  globe.addFlight({ from: "a", to: "b", amount: 4 });
  f.tick(2500);
  assert.deepEqual(f.text, []);
  globe.destroy();
  assert.equal(f.frames.size, 0);
  assert.equal(f.listeners.size, 0);
  assert.equal(f.windowListeners.size, 0);
  assert.equal(f.disconnects(), 1);
  assert.equal(f.canvas.style.touchAction, "pan-y");
  globe.destroy();
});

test("hover uses textContent, updates levels, and drag and wheel are interactive", () => {
  const f = fixture();
  const globe = createGlobe(f.canvas, f.tooltip);
  const node = { id: "a", label: "<img src=x>", kind: "source", level: 1, meta: { lat: 0, lon: 0 } };
  globe.setGraph([node], []);
  // The initial tilt puts the origin above the center.
  const x = 210;
  const y = 220 - 168 * Math.sin(20 * Math.PI / 180);
  f.listeners.get("pointermove")({ clientX: x, clientY: y, pointerId: 1 });
  assert.equal(f.tooltip.style.display, "block");
  assert.equal(f.tooltip.textContent, "<img src=x> · source · Level: 1");
  globe.setGraph([{ ...node, level: 7 }], []);
  assert.match(f.tooltip.textContent, /Level: 7/);
  globe.updateLevels({ from: "a", to: "a", source_level: 5, target_level: 7 });
  assert.match(f.tooltip.textContent, /Level: 7/);
  globe.updateLevels({ from: "a", to: "missing", source_level: 3, target_level: 4 });
  assert.match(f.tooltip.textContent, /Level: 3/);
  f.listeners.get("pointerdown")({ button: 0, clientX: x, clientY: y, pointerId: 1 });
  f.listeners.get("pointermove")({ clientX: x + 120, clientY: y, pointerId: 1 });
  f.listeners.get("pointerup")({ pointerId: 1 });
  assert.equal(f.tooltip.style.display, "none");
  let prevented = false;
  f.listeners.get("wheel")({ deltaY: -100, preventDefault() { prevented = true; } });
  f.tick(100);
  assert.equal(prevented, true);
  assert.ok(f.circles[0].radius > 168);
  f.listeners.get("pointerleave")();
  assert.equal(f.tooltip.style.display, "none");
  globe.destroy();
});

test("drag rotation becomes less sensitive as zoom increases", () => {
  for (const zoom of [1, 2]) {
    const f = fixture();
    const globe = createGlobe(f.canvas, f.tooltip);
    globe.setGraph([{ id: "a", meta: { lat: 0, lon: 0 } }], []);
    f.listeners.get("wheel")({ deltaY: -Math.log(zoom) * 1000, preventDefault() {} });
    f.listeners.get("pointerdown")({ button: 0, pointerId: 1, clientX: 100, clientY: 100 });
    f.listeners.get("pointermove")({ pointerId: 1, clientX: 120, clientY: 115 });
    f.listeners.get("pointerup")({ pointerId: 1 });
    f.tick(1);
    const yaw = 20 * 0.007 / zoom;
    const pitch = -20 * Math.PI / 180 + 15 * 0.007 / zoom;
    const node = f.circles[1];
    assert.ok(Math.abs((node.x - 200) / f.circles[0].radius - Math.sin(yaw)) < 1e-10);
    assert.ok(Math.abs((200 - node.y) / f.circles[0].radius + Math.cos(yaw) * Math.sin(pitch)) < 1e-10);
    globe.destroy();
  }
});

test("pinch zoom is bounded and does not select a city or rotate the globe", () => {
  const f = fixture();
  const selections = [];
  const globe = createGlobe(f.canvas, f.tooltip, node => selections.push(node));
  globe.setGraph([{ id: "a", meta: { lat: 0, lon: 0 } }], []);
  const down = f.listeners.get("pointerdown");
  const move = f.listeners.get("pointermove");
  const up = f.listeners.get("pointerup");
  down({ button: 0, pointerType: "touch", pointerId: 1, clientX: 160, clientY: 160 });
  down({ button: 0, pointerType: "touch", pointerId: 2, clientX: 260, clientY: 160 });
  move({ pointerType: "touch", pointerId: 2, clientX: 360, clientY: 160 });
  f.tick(1);
  assert.equal(f.circles[0].radius, 168 * 2);
  assert.equal(f.circles[1].x, 200);
  move({ pointerType: "touch", pointerId: 2, clientX: 100160, clientY: 160 });
  f.tick(1.5);
  const maxRadius = f.circles[0].radius;
  move({ pointerType: "touch", pointerId: 2, clientX: 200160, clientY: 160 });
  f.tick(1.75);
  assert.equal(f.circles[0].radius, maxRadius);
  move({ pointerType: "touch", pointerId: 2, clientX: 161, clientY: 160 });
  f.tick(2);
  assert.equal(f.circles[0].radius, 168 * 0.6);
  up({ pointerId: 2 });
  move({ pointerType: "touch", pointerId: 1, clientX: 180, clientY: 160 });
  f.tick(3);
  assert.equal(f.circles[1].x, 200);
  up({ pointerId: 1 });
  assert.deepEqual(selections, []);
  globe.destroy();
});

test("city taps and clicks select visible nodes, update details, and ignore drags or cancellation", () => {
  const f = fixture();
  const selections = [];
  const globe = createGlobe(f.canvas, f.tooltip, node => selections.push(node));
  const node = { id: "a", label: "City", kind: "source", level: 1, meta: { lat: 0, lon: 0 } };
  globe.setGraph([node, { id: "back", meta: { lat: 0, lon: 180 } }], []);
  const x = 210;
  const y = 220 - 168 * Math.sin(20 * Math.PI / 180);
  const down = f.listeners.get("pointerdown");
  const move = f.listeners.get("pointermove");
  const up = f.listeners.get("pointerup");
  const event = { button: 0, pointerType: "touch", pointerId: 1, clientX: x + 20, clientY: y };
  down(event);
  up(event);
  assert.equal(selections.at(-1).id, "a");
  globe.updateLevels({ from: "a", to: "other", source_level: 3 });
  assert.equal(selections.at(-1).level, 3);
  globe.setGraph([{ ...node, level: 4 }], []);
  assert.equal(selections.at(-1).level, 4);
  globe.setGraph([], []);
  assert.equal(selections.at(-1), null);
  globe.setGraph([node], []);
  down(event);
  move({ ...event, clientX: x + 40 });
  up({ ...event, clientX: x + 40 });
  assert.equal(selections.at(-1), null);
  down(event);
  f.listeners.get("pointercancel")(event);
  assert.equal(selections.at(-1), null);
  globe.destroy();

  const mouse = fixture();
  const clicks = [];
  const mouseGlobe = createGlobe(mouse.canvas, mouse.tooltip, node => clicks.push(node));
  mouseGlobe.setGraph([node], []);
  const click = { button: 0, pointerType: "mouse", pointerId: 1, clientX: x, clientY: y };
  mouse.listeners.get("pointerdown")(click);
  mouse.listeners.get("pointerup")(click);
  assert.equal(clicks.at(-1).id, "a");
  mouseGlobe.clearSelection();
  assert.equal(clicks.at(-1), null);
  mouseGlobe.destroy();
});
