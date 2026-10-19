import { seasonIndex } from "./helpers";
import { MAP_H, MAP_W, type Person, type Tile, type World } from "./types";

export const BASE = 32;

export const view = {
  canvas: null as HTMLCanvasElement | null,
  camX: 48,
  camY: 48,
  zoom: 1.1,
  follow: false,
  names: true,
  hoverId: null as string | null,
  selectedId: null as string | null,
};

const ROBES = ["#31443b", "#5c4638", "#3a4e55", "#6a4038", "#2f3330"];

export function jitterOf(id: string) {
  let h = 2166136261;
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const u = (h >>> 0) / 4294967296;
  const v = ((h >>> 11) ^ (h >>> 0)) / 4294967296;
  const vv = Math.abs(v % 1);
  return { x: (u - 0.5) * 0.42, y: (vv - 0.5) * 0.42 };
}

function mix(hex: string, target: string, t: number) {
  const p = (s: string, i: number) => parseInt(s.slice(i, i + 2), 16);
  const a = [p(hex, 1), p(hex, 3), p(hex, 5)];
  const b = [p(target, 1), p(target, 3), p(target, 5)];
  const c = a.map((v, i) => Math.round(v + (b[i]! - v) * t));
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

function landColor(t: Tile, season: number, n: number) {
  let base = "#6d8a58";
  if (t.terrain === "forest") base = "#3f5c45";
  else if (t.terrain === "hill") base = "#8a7d6c";
  else if (t.terrain === "bank") base = "#b7a88a";
  else if (t.terrain === "water") base = t.ford ? "#5d8b90" : "#3e646c";
  if (t.terrain !== "water") {
    if (season === 2) base = mix(base, "#9a7344", t.terrain === "meadow" ? 0.35 : 0.18);
    if (season === 3) base = mix(base, "#d5ddd8", 0.38);
    if (season === 0 && t.terrain === "meadow") base = mix(base, "#7ea36a", 0.25);
  }
  const shift = Math.round((n - 0.5) * 18);
  return mix(base, shift > 0 ? "#ffffff" : "#000000", Math.min(0.16, Math.abs(shift) / 120));
}

export function frameWorld(canvas: HTMLCanvasElement, world: World) {
  const people = world.people.filter((p) => p.alive);
  const rect = canvas.getBoundingClientRect();
  if (!people.length || rect.width < 8) return;
  const cx = people.reduce((s, p) => s + p.x, 0) / people.length;
  const cy = people.reduce((s, p) => s + p.y, 0) / people.length;
  const tile = BASE * view.zoom;
  view.camX = rect.width / 2 - (cx + 0.5) * tile;
  view.camY = rect.height / 2 - (cy + 0.5) * tile;
}

export function drawWorld(canvas: HTMLCanvasElement, world: World, now: number, dt: number) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, rect.width);
  const h = Math.max(1, rect.height);
  const bw = Math.round(w * dpr);
  const bh = Math.round(h * dpr);
  if (canvas.width !== bw || canvas.height !== bh) {
    canvas.width = bw;
    canvas.height = bh;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const selected = view.selectedId ? world.people.find((p) => p.id === view.selectedId) : undefined;
  if (view.follow && selected?.alive) {
    const tile = BASE * view.zoom;
    const j = jitterOf(selected.id);
    const tx = w / 2 - (selected.x + 0.5 + j.x) * tile;
    const ty = h / 2 - (selected.y + 0.5 + j.y) * tile;
    const k = 1 - Math.exp(-7 * Math.max(0.016, dt));
    view.camX += (tx - view.camX) * k;
    view.camY += (ty - view.camY) * k;
  }

  const season = seasonIndex(world.day);
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, season === 3 ? "#1a1e1d" : season === 2 ? "#1c1914" : "#171614");
  sky.addColorStop(1, "#12110f");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  const tile = BASE * view.zoom;
  const x0 = Math.max(0, Math.floor(-view.camX / tile) - 1);
  const y0 = Math.max(0, Math.floor(-view.camY / tile) - 1);
  const x1 = Math.min(MAP_W - 1, Math.ceil((w - view.camX) / tile) + 1);
  const y1 = Math.min(MAP_H - 1, Math.ceil((h - view.camY) / tile) + 1);

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = world.tiles[y * MAP_W + x]!;
      const sx = view.camX + x * tile;
      const sy = view.camY + y * tile;
      const n = ((x * 13 + y * 7) % 10) / 10;
      ctx.fillStyle = landColor(t, season, n);
      ctx.fillRect(sx, sy, tile + 0.5, tile + 0.5);
      if (t.terrain === "water") {
        ctx.strokeStyle = "rgba(220,236,236,0.22)";
        ctx.lineWidth = 1;
        const wave = Math.sin(now / 700 + y) * tile * 0.06;
        ctx.beginPath();
        ctx.moveTo(sx + tile * 0.15, sy + tile * 0.45 + wave);
        ctx.lineTo(sx + tile * 0.85, sy + tile * 0.45 - wave);
        ctx.stroke();
        if (t.ford) {
          ctx.fillStyle = "rgba(243,240,232,0.18)";
          ctx.fillRect(sx + tile * 0.3, sy + tile * 0.38, tile * 0.4, tile * 0.18);
        }
      } else if (t.terrain === "forest" && t.wood > 14) {
        drawTree(ctx, sx, sy, tile, 0.9 + n * 0.3);
      } else if (t.terrain === "forest") {
        ctx.fillStyle = "#4a3428";
        ctx.fillRect(sx + tile * 0.46, sy + tile * 0.55, tile * 0.08, tile * 0.12);
      } else if (t.terrain === "meadow" && t.plants > 18) {
        ctx.strokeStyle = "rgba(28,48,32,0.28)";
        ctx.beginPath();
        ctx.moveTo(sx + tile * 0.3, sy + tile * 0.7);
        ctx.lineTo(sx + tile * 0.34, sy + tile * 0.48);
        ctx.moveTo(sx + tile * 0.62, sy + tile * 0.72);
        ctx.lineTo(sx + tile * 0.58, sy + tile * 0.5);
        ctx.stroke();
      } else if (t.terrain === "hill") {
        ctx.strokeStyle = "rgba(50,42,34,0.25)";
        ctx.beginPath();
        ctx.arc(sx + tile * 0.5, sy + tile * 0.72, tile * 0.28, Math.PI, 0);
        ctx.stroke();
      }
      if (t.traffic > 4 && t.terrain !== "water") {
        ctx.fillStyle = `rgba(40,32,24,${Math.min(0.18, t.traffic / 120)})`;
        ctx.fillRect(sx, sy, tile, tile);
      }
      if (t.farm > 0) {
        ctx.strokeStyle = t.farm > 55 ? "#2f5a3a" : "#7d6840";
        ctx.lineWidth = Math.max(1, tile * 0.04);
        for (let i = 0; i < 3; i++) {
          const yy = sy + tile * (0.32 + i * 0.18);
          ctx.beginPath();
          ctx.moveTo(sx + tile * 0.22, yy);
          ctx.lineTo(sx + tile * 0.78, yy);
          ctx.stroke();
        }
      }
      if (t.shelter > 0) drawShelter(ctx, sx, sy, tile, t.shelter);
      if (t.cache > 0) {
        ctx.fillStyle = "#c4b396";
        ctx.fillRect(sx + tile * 0.18, sy + tile * 0.7, tile * 0.12, tile * 0.08);
      }
    }
  }

  for (const g of world.archive) {
    const j = jitterOf(g.id);
    const sx = view.camX + (g.x + 0.5 + j.x) * tile;
    const sy = view.camY + (g.y + 0.72) * tile;
    ctx.fillStyle = "#d9d3c6";
    ctx.beginPath();
    ctx.ellipse(sx, sy, tile * 0.08, tile * 0.05, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const people = world.people.filter((p) => p.alive).sort((a, b) => a.y - b.y);
  for (const p of people) drawPerson(ctx, p, tile, now, p.id === view.selectedId || p.id === view.hoverId);

  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  for (const s of world.settlements) {
    const sx = view.camX + (s.x + 0.5) * tile;
    const sy = view.camY + s.y * tile - 4;
    ctx.font = `500 ${Math.max(11, Math.round(12 * Math.min(view.zoom, 1.4)))}px "WenQuanYi Zen Hei", sans-serif`;
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(18,17,15,0.72)";
    ctx.strokeText(s.name, sx, sy);
    ctx.fillStyle = "#f3f0e8";
    ctx.fillText(s.name, sx, sy);
  }

  if (view.names && view.zoom >= 0.9) {
    ctx.textBaseline = "bottom";
    for (const p of people) {
      const show = view.zoom >= 1.25 || p.id === view.selectedId || p.id === view.hoverId || p.isPlayer;
      if (!show) continue;
      const j = jitterOf(p.id);
      const sx = view.camX + (p.x + 0.5 + j.x) * tile;
      const sy = view.camY + (p.y + 0.5 + j.y) * tile - tile * 0.42;
      ctx.font = `500 ${Math.max(11, Math.round(12 * Math.min(view.zoom, 1.5)))}px "WenQuanYi Zen Hei", sans-serif`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(243,240,232,0.9)";
      ctx.strokeText(p.name, sx, sy);
      ctx.fillStyle = "#1a1916";
      ctx.fillText(p.name, sx, sy);
    }
  }
}

function drawTree(ctx: CanvasRenderingContext2D, sx: number, sy: number, tile: number, scale: number) {
  ctx.fillStyle = "#4a3428";
  ctx.fillRect(sx + tile * 0.46, sy + tile * 0.5, Math.max(1, tile * 0.08), tile * 0.26);
  ctx.fillStyle = "#2c5340";
  ctx.beginPath();
  ctx.arc(sx + tile * 0.5, sy + tile * 0.4, tile * 0.2 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(243,240,232,0.08)";
  ctx.beginPath();
  ctx.arc(sx + tile * 0.44, sy + tile * 0.34, tile * 0.07, 0, Math.PI * 2);
  ctx.fill();
}

function drawShelter(ctx: CanvasRenderingContext2D, sx: number, sy: number, tile: number, level: number) {
  if (level >= 2) {
    ctx.fillStyle = "#6b4e38";
    ctx.beginPath();
    ctx.moveTo(sx + tile * 0.18, sy + tile * 0.58);
    ctx.lineTo(sx + tile * 0.5, sy + tile * 0.26);
    ctx.lineTo(sx + tile * 0.82, sy + tile * 0.58);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#8d6b4a";
    ctx.fillRect(sx + tile * 0.3, sy + tile * 0.58, tile * 0.4, tile * 0.24);
    return;
  }
  ctx.strokeStyle = "#6b4e38";
  ctx.lineWidth = Math.max(1.5, tile * 0.06);
  ctx.beginPath();
  ctx.moveTo(sx + tile * 0.28, sy + tile * 0.7);
  ctx.lineTo(sx + tile * 0.5, sy + tile * 0.4);
  ctx.lineTo(sx + tile * 0.72, sy + tile * 0.7);
  ctx.stroke();
}

function drawPerson(
  ctx: CanvasRenderingContext2D,
  p: Person,
  tile: number,
  now: number,
  hot: boolean,
) {
  const j = jitterOf(p.id);
  const bob = p.task && p.task.type !== "rest" ? Math.sin(now / 180 + p.x) * tile * 0.03 : 0;
  const scale = p.age < 12 ? 0.72 : 1;
  const sx = view.camX + (p.x + 0.5 + j.x) * tile;
  const sy = view.camY + (p.y + 0.62 + j.y) * tile + bob;
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.beginPath();
  ctx.ellipse(sx, sy + tile * 0.06, tile * 0.12 * scale, tile * 0.045 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = ROBES[p.robe % ROBES.length] ?? ROBES[0]!;
  ctx.beginPath();
  ctx.moveTo(sx, sy - tile * 0.26 * scale);
  ctx.lineTo(sx - tile * 0.13 * scale, sy + tile * 0.02);
  ctx.lineTo(sx + tile * 0.13 * scale, sy + tile * 0.02);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#e4d2bf";
  ctx.beginPath();
  ctx.arc(sx, sy - tile * 0.3 * scale, tile * 0.07 * scale, 0, Math.PI * 2);
  ctx.fill();
  if (p.isPlayer || hot) {
    ctx.strokeStyle = p.isPlayer ? "#f3f0e8" : "#e7e2d8";
    ctx.lineWidth = hot ? 2 : 1;
    ctx.beginPath();
    ctx.arc(sx, sy - tile * 0.12 * scale, tile * 0.24 * scale, 0, Math.PI * 2);
    ctx.stroke();
  }
}

export function hitTest(world: World, cssX: number, cssY: number) {
  const tile = BASE * view.zoom;
  const wx = (cssX - view.camX) / tile;
  const wy = (cssY - view.camY) / tile;
  let personId: string | null = null;
  let best = tile * 0.42;
  for (const p of world.people) {
    if (!p.alive) continue;
    const j = jitterOf(p.id);
    const dx = (p.x + 0.5 + j.x - wx) * tile;
    const dy = (p.y + 0.55 + j.y - wy) * tile;
    const d = Math.hypot(dx, dy);
    if (d < best) {
      best = d;
      personId = p.id;
    }
  }
  const x = Math.floor(wx);
  const y = Math.floor(wy);
  return { personId, x, y, inside: x >= 0 && y >= 0 && x < MAP_W && y < MAP_H };
}
