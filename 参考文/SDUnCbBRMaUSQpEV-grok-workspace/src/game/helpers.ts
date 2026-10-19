import {
  DAYS_PER_YEAR,
  MAP_H,
  MAP_W,
  SEASON_LEN,
  type ChronicleEvent,
  type KnowKey,
  type Person,
  type SeasonName,
  type Tile,
  type World,
} from "./types.ts";

export function clamp(n: number, a: number, b: number) {
  return Math.max(a, Math.min(b, n));
}

export function nextRand(state: number): { value: number; state: number } {
  let a = state | 0;
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, state: a >>> 0 };
}

export function rnd(world: World): number {
  const r = nextRand(world.rng);
  world.rng = r.state;
  return r.value;
}

export function irnd(world: World, n: number): number {
  return Math.floor(rnd(world) * n);
}

export function hashSeed(input: string): number {
  let h = 2166136261;
  for (const c of input) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

export function idx(x: number, y: number) {
  return y * MAP_W + x;
}

export function inBounds(x: number, y: number) {
  return x >= 0 && y >= 0 && x < MAP_W && y < MAP_H;
}

export function getTile(world: World, x: number, y: number): Tile | null {
  if (!inBounds(x, y)) return null;
  return world.tiles[idx(x, y)] ?? null;
}

export function isWalkable(world: World, x: number, y: number) {
  const t = getTile(world, x, y);
  return !!t && (t.terrain !== "water" || !!t.ford);
}

export function yearOf(day: number) {
  return Math.floor(day / DAYS_PER_YEAR) + 1;
}

export function seasonIndex(day: number) {
  return Math.floor((day % DAYS_PER_YEAR) / SEASON_LEN);
}

export function seasonName(day: number): SeasonName {
  return (["春", "夏", "秋", "冬"] as const)[seasonIndex(day)] ?? "春";
}

export function dayInSeason(day: number) {
  return (day % SEASON_LEN) + 1;
}

export function dateLabel(day: number) {
  return {
    year: yearOf(day),
    season: seasonName(day),
    day: dayInSeason(day),
    si: seasonIndex(day),
  };
}

export function pairKey(a: string, b: string) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function getTrust(world: World, a: string, b: string) {
  if (a === b) return 0;
  return world.bonds[pairKey(a, b)] ?? 0;
}

export function addTrust(world: World, a: string, b: string, d: number) {
  if (a === b) return;
  const k = pairKey(a, b);
  world.bonds[k] = clamp((world.bonds[k] ?? 0) + d, -100, 100);
}

export function remember(
  world: World,
  p: Person,
  text: string,
  kind: "event" | "person" | "knowledge" = "event",
  aboutId?: string,
) {
  if (p.memories.some((m) => m.text === text)) return;
  p.memories.unshift({ year: yearOf(world.day), text, kind, aboutId });
  if (p.memories.length > 12) p.memories.pop();
}

export function chronicle(
  world: World,
  kind: string,
  text: string,
  important: boolean,
) {
  const ev: ChronicleEvent = {
    id: world.nextEvent++,
    day: world.day,
    year: yearOf(world.day),
    kind,
    text,
    important,
  };
  world.chronicle.push(ev);
  if (world.chronicle.length > 260) {
    const drop = world.chronicle.findIndex((e) => !e.important);
    if (drop >= 0) world.chronicle.splice(drop, 1);
    else world.chronicle.shift();
  }
}

export function living(world: World) {
  return world.people.filter((p) => p.alive);
}

export function personById(world: World, id?: string) {
  if (!id) return undefined;
  return world.people.find((p) => p.id === id);
}

export function manhattan(ax: number, ay: number, bx: number, by: number) {
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

export function chebyshev(ax: number, ay: number, bx: number, by: number) {
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

export function bestShelterAt(world: World, x: number, y: number, radius: number) {
  let best: 0 | 1 | 2 = 0;
  let bx = x;
  let by = y;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const t = getTile(world, x + dx, y + dy);
      if (t && t.shelter > best) {
        best = t.shelter;
        bx = x + dx;
        by = y + dy;
      }
    }
  }
  return { level: best, x: bx, y: by };
}

const DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/** Move one tile along a shortest walkable path. Returns true if already there. */
export function stepToward(world: World, p: Person, tx: number, ty: number) {
  if (p.x === tx && p.y === ty) return true;
  if (!isWalkable(world, tx, ty)) return false;
  const start = idx(p.x, p.y);
  const parent = new Int32Array(MAP_W * MAP_H);
  parent.fill(-1);
  const qx = [p.x];
  const qy = [p.y];
  parent[start] = start;
  let head = 0;
  let found = false;
  while (head < qx.length && head < 1000) {
    const x = qx[head]!;
    const y = qy[head]!;
    head++;
    if (x === tx && y === ty) {
      found = true;
      break;
    }
    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (!isWalkable(world, nx, ny)) continue;
      const ni = idx(nx, ny);
      if (parent[ni] !== -1) continue;
      parent[ni] = idx(x, y);
      qx.push(nx);
      qy.push(ny);
    }
  }
  if (!found) return false;
  let cx = tx;
  let cy = ty;
  let guard = 0;
  while (guard++ < 1000) {
    const pi = parent[idx(cx, cy)]!;
    if (pi === start) break;
    if (pi < 0) return false;
    cx = pi % MAP_W;
    cy = Math.floor(pi / MAP_W);
  }
  if (cx === p.x && cy === p.y) return false;
  p.x = cx;
  p.y = cy;
  const tile = getTile(world, cx, cy);
  if (tile) tile.traffic = Math.min(30, tile.traffic + 1);
  return p.x === tx && p.y === ty;
}

export function nearestPerson(
  world: World,
  p: Person,
  pred: (o: Person) => boolean,
  radius = 99,
) {
  let best: Person | null = null;
  let bestD = radius + 1;
  for (const o of world.people) {
    if (!o.alive || o.id === p.id || !pred(o)) continue;
    const d = chebyshev(p.x, p.y, o.x, o.y);
    if (d < bestD) {
      best = o;
      bestD = d;
    }
  }
  return best;
}

export function findTile(
  world: World,
  ox: number,
  oy: number,
  radius: number,
  score: (t: Tile, x: number, y: number, dist: number) => number,
) {
  let bx = ox;
  let by = oy;
  let bs = -Infinity;
  const r2 = radius;
  for (let y = Math.max(0, oy - r2); y <= Math.min(MAP_H - 1, oy + r2); y++) {
    for (let x = Math.max(0, ox - r2); x <= Math.min(MAP_W - 1, ox + r2); x++) {
      if (!isWalkable(world, x, y)) continue;
      const t = world.tiles[idx(x, y)]!;
      const d = manhattan(ox, oy, x, y);
      const s = score(t, x, y, d);
      if (s > bs) {
        bs = s;
        bx = x;
        by = y;
      }
    }
  }
  return { x: bx, y: by, score: bs };
}

export const TECH_NAME: Record<KnowKey, string> = {
  forage: "哪些植物能吃",
  plant: "把种子种活",
  camp: "用木头搭棚",
  hut: "能过夜的屋子",
  stone: "石片能当工具",
};

export function holdersOf(world: World, key: KnowKey) {
  let n = 0;
  for (const p of world.people) if (p.alive && p.know[key]) n++;
  return n;
}

export function learn(world: World, p: Person, key: KnowKey, how: string) {
  if (p.know[key]) return false;
  p.know[key] = true;
  const name = TECH_NAME[key];
  let origin = world.techs.find((t) => t.key === key);
  if (!origin) {
    origin = { key, year: yearOf(world.day), byId: p.id, taught: 0 };
    world.techs.push(origin);
    chronicle(world, "discover", `${p.name}弄明白了${name}。${how}`, true);
    world.chime++;
  } else if (origin.innate) {
    origin.taught++;
    if (origin.taught <= 3) {
      chronicle(world, "spread", `${p.name}从别人那里学会了${name}。`, false);
    }
  } else {
    const h = holdersOf(world, key);
    if (h === 2 || h === 4 || h === 8) {
      chronicle(world, "spread", `${name}传到了更多人手里。${p.name}学会了。`, h === 2);
    }
  }
  remember(world, p, `我学会了：${name}。`, "knowledge");
  return true;
}

export function displayName(p: { surname: string; given: string }) {
  return `${p.surname}${p.given}`;
}
