import { geoOrthographic, geoPath } from "d3-geo";
import { feature } from "topojson-client";
import landAtlas from "world-atlas/land-110m.json" with { type: "json" };

const RAD = Math.PI / 180;
const FLIGHT_DURATION = 2200;
const MIN_ZOOM = 0.6;
const MAX_ZOOM = 5.4;
const LAND = feature(landAtlas, landAtlas.objects.land);
export const SHOW_LAND_BY_DEFAULT = true;

/** Coordinates are deliberately not coerced: missing metadata is not (0, 0). */
export function validCoordinates(meta) {
  return meta != null &&
    typeof meta.lat === "number" && Number.isFinite(meta.lat) &&
    typeof meta.lon === "number" && Number.isFinite(meta.lon) &&
    meta.lat >= -90 && meta.lat <= 90 && meta.lon >= -180 && meta.lon <= 180;
}

export function coordinatesToVector(lat, lon) {
  const phi = lat * RAD;
  const lambda = lon * RAD;
  return [Math.cos(phi) * Math.sin(lambda), Math.sin(phi), Math.cos(phi) * Math.cos(lambda)];
}

function normalize(v) {
  const length = Math.hypot(...v);
  return v.map(value => value / length);
}

/** Points on the shorter great-circle arc, including a stable antipodal case. */
export function arcPoint(a, b, t) {
  const dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
  const angle = Math.acos(dot);
  if (angle < 1e-8) return [...a];
  let perpendicular = [b[0] - dot * a[0], b[1] - dot * a[1], b[2] - dot * a[2]];
  if (Math.hypot(...perpendicular) < 1e-8) {
    const axis = Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    perpendicular = [
      a[1] * axis[2] - a[2] * axis[1],
      a[2] * axis[0] - a[0] * axis[2],
      a[0] * axis[1] - a[1] * axis[0],
    ];
  }
  perpendicular = normalize(perpendicular);
  return a.map((value, i) => value * Math.cos(angle * t) + perpendicular[i] * Math.sin(angle * t));
}

export function projectVector(vector, yaw, pitch) {
  const [x, y, z] = vector;
  const horizontal = x * Math.cos(yaw) + z * Math.sin(yaw);
  const depth = z * Math.cos(yaw) - x * Math.sin(yaw);
  return {
    x: horizontal,
    y: y * Math.cos(pitch) - depth * Math.sin(pitch),
    z: y * Math.sin(pitch) + depth * Math.cos(pitch),
  };
}

export function landProjection(yaw, pitch, radius, width, height) {
  return geoOrthographic()
    .rotate([yaw / RAD, -pitch / RAD])
    .scale(radius)
    .translate([width / 2, height / 2]);
}

function makeArc(a, b) {
  return Array.from({ length: 81 }, (_, i) => arcPoint(a, b, i / 80));
}

const GRID = [];
for (let lat = -60; lat <= 60; lat += 30) {
  const line = [];
  for (let lon = -180; lon <= 180; lon += 3) line.push(coordinatesToVector(lat, lon));
  GRID.push(line);
}
for (let lon = -180; lon < 180; lon += 30) {
  const line = [];
  for (let lat = -90; lat <= 90; lat += 3) line.push(coordinatesToVector(lat, lon));
  GRID.push(line);
}

export function createGlobe(canvas, tooltip, onSelect = () => {}) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("A 2D canvas context is required");
  const win = canvas.ownerDocument.defaultView;
  let nodes = new Map();
  let routes = [];
  let flights = [];
  let yaw = 0;
  let pitch = -20 * RAD;
  let zoom = 1;
  let width = 0;
  let height = 0;
  let radius = 0;
  const pointers = new Map();
  let pinchDistance = null;
  let hovered = null;
  let selected = null;
  let pointer = null;
  let frame = null;
  let destroyed = false;
  let showLand = SHOW_LAND_BY_DEFAULT;
  let landPath = null;
  let landView = "";
  const previousTouchAction = canvas.style.touchAction;
  canvas.style.touchAction = "none";

  function hideTooltip() {
    hovered = null;
    if (tooltip) tooltip.style.display = "none";
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    width = Math.max(0, rect.width);
    height = Math.max(0, rect.height);
    const dpr = win.devicePixelRatio || 1;
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    radius = Math.max(0, Math.min(width, height) * 0.42 * zoom);
  }

  function screen(vector, altitude = 0) {
    const p = projectVector(vector, yaw, pitch);
    const scale = 1 + altitude;
    const x = p.x * scale;
    const y = p.y * scale;
    return {
      x: width / 2 + x * radius,
      y: height / 2 - y * radius,
      visible: p.z >= 0 || x * x + y * y > 1,
      depth: p.z,
    };
  }

  function trace(points, color, lineWidth) {
    ctx.beginPath();
    let previous = null;
    for (const point of points) {
      if (point.visible) {
        if (previous?.visible) ctx.lineTo(point.x, point.y);
        else ctx.moveTo(point.x, point.y);
      }
      previous = point;
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }

  function drawGrid() {
    for (const line of GRID) trace(line.map(point => screen(point)), "rgba(132, 197, 232, 0.18)", 0.7);
  }

  function drawLand() {
    const view = `${yaw},${pitch},${radius},${width},${height}`;
    if (view !== landView) {
      landPath = new win.Path2D(geoPath(landProjection(yaw, pitch, radius, width, height))(LAND));
      landView = view;
    }
    ctx.fillStyle = "#47766c";
    ctx.fill(landPath);
  }

  function drawArc(arc, color, altitude = 0) {
    const points = arc.map((point, i) => screen(point, altitude * Math.sin(Math.PI * i / 80)));
    trace(points, color, 1.2);
  }

  function findNode(point, limit) {
    let nearest = null;
    let distance = limit;
    for (const node of nodes.values()) {
      const p = screen(node.vector);
      if (!p.visible) continue;
      const d = Math.hypot(p.x - point.x, p.y - point.y);
      if (d < distance) {
        nearest = node;
        distance = d;
      }
    }
    return nearest;
  }

  function updateHover() {
    if (!pointer || pointers.size || !radius) {
      hideTooltip();
      return;
    }
    const nearest = findNode(pointer, 12);
    if (!nearest) {
      hideTooltip();
      return;
    }
    hovered = nearest.id;
    if (tooltip) {
      tooltip.textContent = `${nearest.label ?? nearest.id} · ${nearest.kind ?? ""} · Level: ${nearest.level ?? ""}`;
      tooltip.style.position = "fixed";
      tooltip.style.left = `${pointer.clientX + 14}px`;
      tooltip.style.top = `${pointer.clientY + 14}px`;
      tooltip.style.display = "block";
      tooltip.style.pointerEvents = "none";
    }
  }

  function draw(time) {
    if (destroyed) return;
    // Detect device-pixel-ratio changes even when the CSS size does not change.
    resize();
    ctx.clearRect(0, 0, width, height);
    flights = flights.filter(flight => time - flight.start < FLIGHT_DURATION);
    if (radius > 0) {
      const cx = width / 2;
      const cy = height / 2;
      const gradient = ctx.createRadialGradient(cx - radius * 0.35, cy - radius * 0.4, radius * 0.04, cx, cy, radius);
      gradient.addColorStop(0, "#205976");
      gradient.addColorStop(0.65, "#10324d");
      gradient.addColorStop(1, "#07182b");
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = gradient;
      ctx.fill();
      ctx.strokeStyle = "rgba(120, 206, 247, 0.7)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      if (showLand) drawLand();
      drawGrid();
      for (const route of routes) drawArc(route, "rgba(102, 210, 240, 0.42)");
      for (const flight of flights) {
        const t = Math.max(0, Math.min(1, (time - flight.start) / FLIGHT_DURATION));
        const p = screen(arcPoint(flight.from, flight.to, t), 0.18 * Math.sin(Math.PI * t));
        if (p.visible) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
          ctx.fillStyle = "#ffcf7a";
          ctx.fill();
          if (flight.amount != null) {
            ctx.font = "12px sans-serif";
            ctx.fillText(String(flight.amount), p.x + 7, p.y - 7);
          }
        }
      }
      updateHover();
      for (const node of nodes.values()) {
        const p = screen(node.vector);
        if (!p.visible) continue;
        ctx.beginPath();
        ctx.arc(p.x, p.y, node.id === hovered || node.id === selected ? 5 : 3.5, 0, Math.PI * 2);
        ctx.fillStyle = node.id === hovered || node.id === selected ? "#ffffff" : "#71e5ee";
        ctx.fill();
      }
    } else hideTooltip();
    frame = win.requestAnimationFrame(draw);
  }

  function onPointerDown(event) {
    if (event.button !== 0) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, moved: false, pinched: false, type: event.pointerType });
    canvas.setPointerCapture?.(event.pointerId);
    if (pointers.size > 1) {
      for (const point of pointers.values()) {
        point.moved = true;
        point.pinched = true;
      }
      const [a, b] = pointers.values();
      pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
    }
    hideTooltip();
  }
  function onPointerMove(event) {
    const rect = canvas.getBoundingClientRect();
    if (event.pointerType !== "touch") {
      pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top, clientX: event.clientX, clientY: event.clientY };
    }
    const point = pointers.get(event.pointerId);
    if (point) {
      const dx = event.clientX - point.x;
      const dy = event.clientY - point.y;
      point.x = event.clientX;
      point.y = event.clientY;
      if (Math.hypot(point.x - point.startX, point.y - point.startY) > 6) point.moved = true;
      if (pointers.size === 1 && point.moved && !point.pinched) {
        yaw += dx * 0.007 / zoom;
        pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, pitch + dy * 0.007 / zoom));
      } else if (pointers.size === 2) {
        const [a, b] = pointers.values();
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinchDistance > 0 && distance > 0) {
          zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom * distance / pinchDistance));
        }
        pinchDistance = distance;
      }
    }
    updateHover();
  }
  function finishPointer(event, cancelled = false) {
    const point = pointers.get(event.pointerId);
    if (!point) return;
    pointers.delete(event.pointerId);
    pinchDistance = null;
    if (!cancelled && !point.moved && radius) {
      const rect = canvas.getBoundingClientRect();
      const x = event.clientX ?? point.x;
      const y = event.clientY ?? point.y;
      if (Math.hypot(x - point.startX, y - point.startY) <= 6) {
        const node = findNode({ x: x - rect.left, y: y - rect.top }, point.type === "touch" ? 24 : 12);
        selected = node?.id ?? null;
        onSelect(node ?? null);
      }
    }
    if (canvas.hasPointerCapture?.(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    updateHover();
  }
  function onPointerUp(event) {
    finishPointer(event);
  }
  function onPointerCancel(event) {
    finishPointer(event, true);
  }
  function onLostPointerCapture(event) {
    finishPointer(event, true);
  }
  function refreshSelection() {
    if (selected !== null) {
      const node = nodes.get(selected);
      if (!node) selected = null;
      onSelect(node ?? null);
    }
  }
  function onPointerLeave() {
    pointer = null;
    hideTooltip();
  }
  function onWheel(event) {
    event.preventDefault();
    zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom * Math.exp(-event.deltaY * 0.001)));
  }
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerCancel);
  canvas.addEventListener("lostpointercapture", onLostPointerCapture);
  canvas.addEventListener("pointerleave", onPointerLeave);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  win.addEventListener("resize", resize);
  const observer = win.ResizeObserver ? new win.ResizeObserver(resize) : null;
  observer?.observe(canvas);
  resize();
  hideTooltip();
  frame = win.requestAnimationFrame(draw);

  return {
    setShowLand(visible) {
      if (destroyed) return;
      showLand = visible;
    },
    setGraph(rawNodes, links) {
      if (destroyed) return;
      nodes = new Map();
      for (const node of rawNodes) {
        if (validCoordinates(node.meta)) {
          nodes.set(node.id, { ...node, vector: coordinatesToVector(node.meta.lat, node.meta.lon) });
        }
      }
      routes = [];
      for (const link of links) {
        const from = nodes.get(link.from);
        const to = nodes.get(link.to);
        if (from && to) routes.push(makeArc(from.vector, to.vector));
      }
      refreshSelection();
      updateHover();
    },
    updateLevels(event) {
      if (destroyed) return;
      const source = nodes.get(event.from);
      const target = nodes.get(event.to);
      if (source) source.level = event.source_level;
      if (target) target.level = event.target_level;
      refreshSelection();
      updateHover();
    },
    addFlight(event) {
      if (destroyed) return;
      const from = nodes.get(event.from);
      const to = nodes.get(event.to);
      if (!from || !to) return;
      flights.push({ from: from.vector, to: to.vector, amount: event.amount, start: win.performance.now() });
    },
    clearFlights() {
      flights = [];
    },
    clearSelection() {
      selected = null;
      onSelect(null);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      win.cancelAnimationFrame(frame);
      observer?.disconnect();
      win.removeEventListener("resize", resize);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerCancel);
      canvas.removeEventListener("lostpointercapture", onLostPointerCapture);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("wheel", onWheel);
      for (const id of pointers.keys()) {
        if (canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id);
      }
      pointers.clear();
      pointer = null;
      canvas.style.touchAction = previousTouchAction;
      hideTooltip();
    },
  };
}
