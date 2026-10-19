import { seasonOf } from "./format";
import { hash2 } from "./rng";
import type { Agent, World } from "./types";

export const TILE = 36;

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

const GRASS = ["#6d8c4c", "#7c9a56", "#628445", "#88a25f"];
const FOREST = ["#2f4c30", "#29462c", "#385838"];
const HILL = ["#a58b66", "#967d5b", "#b39974"];
const WET = ["#4d7660", "#3e6754", "#5b8670"];
const SAND = ["#c6b48a", "#b5a278"];

export function fitCamera(viewW: number, viewH: number, world: World): Camera {
  const pad = 20;
  const zx = (viewW - pad * 2) / (world.width * TILE);
  const zy = (viewH - pad * 2) / (world.height * TILE);
  const zoom = Math.max(0.42, Math.min(zx, zy, 2.4));
  const mapW = world.width * TILE * zoom;
  const mapH = world.height * TILE * zoom;
  return { zoom, x: (viewW - mapW) / 2, y: (viewH - mapH) / 2 };
}

export function drawWorld(
  ctx: CanvasRenderingContext2D,
  world: World,
  cam: Camera,
  viewW: number,
  viewH: number,
  selectedId: string | null,
  time: number,
  names: boolean,
) {
  ctx.clearRect(0, 0, viewW, viewH);
  const size = TILE * cam.zoom;
  const season = seasonOf(world.day);

  for (let y = 0; y < world.height; y++) {
    for (let x = 0; x < world.width; x++) {
      const px = cam.x + x * size;
      const py = cam.y + y * size;
      if (px > viewW || py > viewH || px + size < 0 || py + size < 0) continue;
      const t = world.tiles[y * world.width + x]!;
      const n = hash2(x, y, world.seed);
      ctx.fillStyle = biomeFill(t.biome, n);
      ctx.fillRect(px, py, size + 0.5, size + 0.5);

      if (t.biome === "water") drawWater(ctx, px, py, size, time, x, y);
      else if (t.biome === "forest") drawTrees(ctx, px, py, size, n);
      else if (t.biome === "grass" || t.biome === "wet") drawTufts(ctx, px, py, size, n, t.plants);
      else if (t.biome === "hill") drawHill(ctx, px, py, size, n, t.stone);

      if (t.traffic > 2.2 && t.biome !== "water") {
        ctx.fillStyle = `rgba(92, 68, 40, ${Math.min(0.38, t.traffic / 28)})`;
        ctx.fillRect(px + size * 0.28, py + size * 0.42, size * 0.44, size * 0.16);
      }
      if (t.farm > 0) drawFarm(ctx, px, py, size, t.farm);
      if (t.structure === "hut") drawHut(ctx, px, py, size);
      if (t.structure === "store") drawStore(ctx, px, py, size, t.stored);
    }
  }

  if (season === "winter") {
    ctx.fillStyle = "rgba(150, 176, 196, 0.16)";
    ctx.fillRect(cam.x, cam.y, world.width * size, world.height * size);
  } else if (season === "autumn") {
    ctx.fillStyle = "rgba(176, 112, 48, 0.08)";
    ctx.fillRect(cam.x, cam.y, world.width * size, world.height * size);
  }

  for (const agent of world.agents) {
    if (agent.alive) continue;
    const p = agentPoint(agent, cam, size);
    drawGrave(ctx, p.x, p.y);
  }

  const living = world.agents.filter((a) => a.alive);
  for (const agent of living) {
    const p = agentPoint(agent, cam, size);
    drawPerson(ctx, agent, p.x, p.y, world.day, agent.id === selectedId, time);
  }

  if (names && size >= 20) {
    ctx.font = `${Math.max(10, Math.min(13, size * 0.34))}px "Noto Sans SC", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (const agent of living) {
      if (!selectedId && size < 26 && living.length > 8) continue;
      if (selectedId && agent.id !== selectedId && size < 30) continue;
      const p = agentPoint(agent, cam, size);
      const label = agent.name;
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(20, 17, 14, 0.75)";
      ctx.strokeText(label, p.x, p.y + size * 0.22);
      ctx.fillStyle = agent.id === selectedId ? "#f3ecdf" : "#e7dcc8";
      ctx.fillText(label, p.x, p.y + size * 0.22);
    }
  }

  if (world.weather === "rain" || world.weather === "storm") {
    ctx.strokeStyle = world.weather === "storm" ? "rgba(214, 226, 234, 0.35)" : "rgba(214, 226, 234, 0.22)";
    ctx.lineWidth = 1;
    const drops = world.weather === "storm" ? 70 : 36;
    for (let i = 0; i < drops; i++) {
      const rx = (i * 127 + time * 0.35) % viewW;
      const ry = (i * 89 + time * 0.55) % viewH;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 3, ry + 10);
      ctx.stroke();
    }
  } else if (world.weather === "frost") {
    ctx.fillStyle = "rgba(240, 246, 250, 0.45)";
    for (let i = 0; i < 40; i++) {
      const rx = (hash2(i, 1, 9) * viewW + time * 0.02) % viewW;
      const ry = (hash2(i, 2, 9) * viewH) % viewH;
      ctx.fillRect(rx, ry, 1.5, 1.5);
    }
  }

  ctx.strokeStyle = "rgba(243, 236, 223, 0.18)";
  ctx.lineWidth = 1;
  ctx.strokeRect(cam.x + 0.5, cam.y + 0.5, world.width * size - 1, world.height * size - 1);
}

function biomeFill(biome: string, n: number) {
  if (biome === "grass") return GRASS[Math.floor(n * GRASS.length) % GRASS.length]!;
  if (biome === "forest") return FOREST[Math.floor(n * FOREST.length) % FOREST.length]!;
  if (biome === "hill") return HILL[Math.floor(n * HILL.length) % HILL.length]!;
  if (biome === "wet") return WET[Math.floor(n * WET.length) % WET.length]!;
  if (biome === "sand") return SAND[Math.floor(n * 2) % 2]!;
  return "#2a6e78";
}

function drawWater(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, time: number, tx: number, ty: number) {
  ctx.fillStyle = "#246872";
  ctx.fillRect(x, y, size + 0.5, size + 0.5);
  ctx.strokeStyle = "rgba(198, 230, 226, 0.28)";
  ctx.lineWidth = 1;
  for (let i = 0; i < 3; i++) {
    const yy = y + ((time * 0.03 + i * size * 0.28 + tx * 5 + ty) % size);
    ctx.beginPath();
    ctx.moveTo(x + 2, yy);
    ctx.lineTo(x + size - 2, yy);
    ctx.stroke();
  }
}

function drawTrees(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, n: number) {
  const count = 2 + Math.floor(n * 2);
  for (let i = 0; i < count; i++) {
    const ox = x + size * (0.28 + ((n * 10 + i * 3.1) % 0.5));
    const oy = y + size * (0.34 + ((n * 7 + i * 2.3) % 0.36));
    ctx.fillStyle = "#6a4a32";
    ctx.fillRect(ox - size * 0.03, oy, size * 0.06, size * 0.16);
    ctx.fillStyle = i % 2 ? "#1e3a24" : "#24462c";
    ctx.beginPath();
    ctx.arc(ox, oy, size * 0.16, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawTufts(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, n: number, plants: number) {
  const count = plants > 55 ? 4 : plants > 25 ? 2 : plants > 8 ? 1 : 0;
  ctx.strokeStyle = plants > 40 ? "rgba(34, 58, 24, 0.55)" : "rgba(34, 58, 24, 0.35)";
  ctx.lineWidth = Math.max(1, size * 0.04);
  for (let i = 0; i < count; i++) {
    const ox = x + size * (0.2 + ((n * 13 + i * 5) % 0.6));
    const oy = y + size * (0.35 + ((n * 9 + i) % 0.4));
    ctx.beginPath();
    ctx.moveTo(ox, oy + size * 0.12);
    ctx.lineTo(ox + size * 0.05, oy);
    ctx.moveTo(ox + size * 0.06, oy + size * 0.12);
    ctx.lineTo(ox + size * 0.1, oy + size * 0.02);
    ctx.stroke();
  }
}

function drawHill(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, n: number, stone: number) {
  ctx.strokeStyle = "rgba(80, 58, 36, 0.35)";
  ctx.beginPath();
  ctx.arc(x + size * 0.5, y + size * 0.72, size * 0.38, Math.PI, 0);
  ctx.stroke();
  if (stone > 2) {
    ctx.fillStyle = "rgba(88, 78, 68, 0.8)";
    ctx.beginPath();
    ctx.arc(x + size * (0.35 + n * 0.2), y + size * 0.48, size * 0.06, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawFarm(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, growth: number) {
  ctx.fillStyle = "rgba(120, 78, 40, 0.35)";
  ctx.fillRect(x + size * 0.16, y + size * 0.2, size * 0.68, size * 0.6);
  ctx.strokeStyle = "rgba(90, 58, 30, 0.45)";
  for (let i = 0; i < 3; i++) {
    const yy = y + size * (0.32 + i * 0.16);
    ctx.beginPath();
    ctx.moveTo(x + size * 0.2, yy);
    ctx.lineTo(x + size * 0.8, yy);
    ctx.stroke();
  }
  const sprouts = Math.max(1, Math.round((growth / 100) * 5));
  ctx.fillStyle = growth > 70 ? "#d8c56a" : "#3f6b34";
  for (let i = 0; i < sprouts; i++) {
    ctx.fillRect(x + size * (0.26 + i * 0.1), y + size * 0.36, size * 0.04, size * 0.14);
  }
}

function drawHut(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.fillStyle = "#6e3a32";
  ctx.beginPath();
  ctx.moveTo(x + size * 0.5, y + size * 0.16);
  ctx.lineTo(x + size * 0.82, y + size * 0.48);
  ctx.lineTo(x + size * 0.18, y + size * 0.48);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#c4a574";
  ctx.fillRect(x + size * 0.28, y + size * 0.46, size * 0.44, size * 0.28);
  ctx.fillStyle = "#3d2a22";
  ctx.fillRect(x + size * 0.44, y + size * 0.56, size * 0.12, size * 0.18);
}

function drawStore(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, stored: number) {
  ctx.fillStyle = "#8a7048";
  ctx.fillRect(x + size * 0.22, y + size * 0.4, size * 0.56, size * 0.32);
  ctx.strokeStyle = "#4e3b28";
  ctx.strokeRect(x + size * 0.22, y + size * 0.4, size * 0.56, size * 0.32);
  if (stored > 0) {
    ctx.fillStyle = "#d8c56a";
    ctx.fillRect(x + size * 0.4, y + size * 0.48, size * 0.18, size * 0.1);
  }
}

function drawGrave(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.fillStyle = "#8d8478";
  ctx.beginPath();
  ctx.ellipse(x, y + 4, 4, 3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(x - 1, y - 6, 2, 8);
}

function drawPerson(
  ctx: CanvasRenderingContext2D,
  agent: Agent,
  x: number,
  y: number,
  day: number,
  selected: boolean,
  time: number,
) {
  const years = (day - agent.birthDay) / 360;
  const s = years < 3 ? 0.58 : years < 12 ? 0.78 : 1;
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.beginPath();
  ctx.ellipse(x, y + 7 * s, 5.5 * s, 2.2 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = `hsl(${agent.hue} 38% 38%)`;
  ctx.beginPath();
  ctx.arc(x, y + 1 * s, 5.4 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f0d2b4";
  ctx.beginPath();
  ctx.arc(x, y - 6 * s, 3.3 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = `hsl(${agent.hue} 25% 18%)`;
  ctx.beginPath();
  ctx.arc(x, y - 7 * s, 3.3 * s, Math.PI, 0);
  ctx.fill();
  if (agent.isPlayer) {
    ctx.strokeStyle = "#d4654a";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y - 1 * s, 10 * s, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (selected) {
    ctx.strokeStyle = "#f3ecdf";
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(x, y - 1 * s, 12 + Math.sin(time / 280) * 0.6, time / 500, time / 500 + 4.6);
    ctx.stroke();
  }
}

function agentPoint(agent: Agent, cam: Camera, size: number) {
  const n = hash2(agent.hue, agent.birthDay, 4);
  const ox = (n - 0.5) * size * 0.28;
  const oy = ((hash2(agent.hue, 3, 8) - 0.5) * size) * 0.2;
  return {
    x: cam.x + (agent.x + 0.5) * size + ox,
    y: cam.y + (agent.y + 0.42) * size + oy,
  };
}

export function screenToTile(cam: Camera, px: number, py: number) {
  const size = TILE * cam.zoom;
  return {
    x: Math.floor((px - cam.x) / size),
    y: Math.floor((py - cam.y) / size),
  };
}
