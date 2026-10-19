import { hash2, makeRng, valueNoise } from "./rng";
import type { Agent, Biome, Tile, Traits, World } from "./types";

const W = 32;
const H = 22;

const SURNAMES = ["林", "河", "柏", "桑", "石", "禾", "云", "叶", "江", "顾", "木", "白"];
const GIVEN = [
  "青", "拾", "安", "晚", "南", "川", "木", "星", "禾", "白", "穗", "望", "归", "宁", "野", "朗", "秋", "溪",
  "小山", "听雨", "未央", "早苗", "暮", "澄", "见山", "慢行", "石生", "江帆",
];

const FOUNDERS: { surname: string; given: string; sex: "f" | "m"; traits: Traits; line: string }[] = [
  {
    surname: "林",
    given: "青",
    sex: "f",
    traits: { curiosity: 0.88, caution: 0.34, warmth: 0.62, diligence: 0.48, generosity: 0.55 },
    line: "我总想知道没踩过的那一块地下面是什么。",
  },
  {
    surname: "河",
    given: "拾",
    sex: "m",
    traits: { curiosity: 0.42, caution: 0.86, warmth: 0.4, diligence: 0.7, generosity: 0.38 },
    line: "先看清楚，再伸手。夜里风大的话，得有地方躲。",
  },
  {
    surname: "柏",
    given: "安",
    sex: "m",
    traits: { curiosity: 0.5, caution: 0.58, warmth: 0.72, diligence: 0.84, generosity: 0.6 },
    line: "手里有活的时候，心里比较稳。",
  },
  {
    surname: "桑",
    given: "晚",
    sex: "f",
    traits: { curiosity: 0.46, caution: 0.4, warmth: 0.9, diligence: 0.44, generosity: 0.86 },
    line: "一个人吃饱不算数。旁边的人要是在抖，我会看见。",
  },
  {
    surname: "石",
    given: "南",
    sex: "m",
    traits: { curiosity: 0.36, caution: 0.78, warmth: 0.28, diligence: 0.66, generosity: 0.22 },
    line: "东西不够的时候，我不一定会让出去。",
  },
  {
    surname: "禾",
    given: "川",
    sex: "f",
    traits: { curiosity: 0.7, caution: 0.52, warmth: 0.58, diligence: 0.63, generosity: 0.5 },
    line: "我喜欢看同一株植物隔几天变成什么样。",
  },
  {
    surname: "云",
    given: "木",
    sex: "m",
    traits: { curiosity: 0.33, caution: 0.6, warmth: 0.3, diligence: 0.8, generosity: 0.35 },
    line: "话少一点也没关系。树枝和石头不会骗我。",
  },
  {
    surname: "叶",
    given: "星",
    sex: "f",
    traits: { curiosity: 0.8, caution: 0.3, warmth: 0.74, diligence: 0.4, generosity: 0.66 },
    line: "我想知道别人脑子里在想什么，也想让他们知道我的。",
  },
];

function fbm(x: number, y: number, seed: number) {
  return (
    valueNoise(x, y, seed) * 0.55 +
    valueNoise(x * 2.1, y * 2.1, seed + 19) * 0.3 +
    valueNoise(x * 4.2, y * 4.2, seed + 47) * 0.15
  );
}

export function fullName(surname: string, given: string) {
  return `${surname}${given}`;
}

export function createWorld(seed: number): World {
  const safeSeed = Math.abs(Math.floor(seed)) % 1_000_000_000 || 1;
  const rng = makeRng(safeSeed);
  const tiles: Tile[] = [];

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const elev = fbm(x / 9, y / 9, safeSeed);
      const moist = fbm(x / 7 + 4, y / 7, safeSeed + 3);
      const river = 10.2 + Math.sin(x * 0.33) * 2.4 + Math.sin(x * 0.11) * 1.3;
      const riverDist = Math.abs(y - river);
      let biome: Biome;
      if (riverDist < 0.85 + valueNoise(x * 0.4, y * 0.4, safeSeed + 9) * 0.45) biome = "water";
      else if (elev > 0.72) biome = "hill";
      else if (moist > 0.66 && elev < 0.55 && riverDist < 3.2) biome = "wet";
      else if (moist > 0.48 && elev < 0.68) biome = "forest";
      else if (moist < 0.28 && elev > 0.4) biome = "sand";
      else biome = "grass";

      const fertility =
        biome === "water" ? 0 : biome === "hill" ? 0.22 : biome === "sand" ? 0.18 : biome === "wet" ? 0.72 : moist * 0.55 + 0.35;

      tiles.push({
        biome,
        fertility: Math.max(0, Math.min(1, fertility)),
        moisture: moist,
        plants:
          biome === "water"
            ? 0
            : biome === "hill"
              ? 8 + hash2(x, y, 2) * 18
              : biome === "sand"
                ? 6 + hash2(x, y, 3) * 14
                : biome === "forest"
                  ? 28 + hash2(x, y, 4) * 40
                  : 48 + hash2(x, y, 5) * 42,
        wood: biome === "forest" ? 10 + Math.floor(hash2(x, y, 6) * 14) : biome === "grass" ? Math.floor(hash2(x, y, 7) * 3) : 0,
        stone: biome === "hill" ? 8 + Math.floor(hash2(x, y, 8) * 10) : biome === "sand" ? 2 : 0,
        farm: 0,
        structure: "none",
        stored: 0,
        traffic: 0,
      });
    }
  }

  const anchor = findAnchor(tiles);
  const spots = collectSpots(tiles, anchor.x, anchor.y, 8);
  const agents: Agent[] = FOUNDERS.map((f, i) => {
    const spot = spots[i % spots.length] ?? anchor;
    const ageYears = 18 + Math.floor(rng.next() * 14);
    return makeAgent({
      id: `p${i + 1}`,
      surname: f.surname,
      given: f.given,
      sex: f.sex,
      traits: f.traits,
      birthDay: -ageYears * 360 - Math.floor(rng.next() * 40),
      x: spot.x,
      y: spot.y,
      hue: (i * 47) % 360,
      hunger: 32 + rng.next() * 22,
      energy: 68 + rng.next() * 24,
      health: 88 + rng.next() * 12,
      line: f.line,
    });
  });

  const world: World = {
    v: 1,
    seed: safeSeed,
    day: 0,
    width: W,
    height: H,
    tiles,
    agents,
    chronicle: [],
    notices: [],
    firsts: {},
    milestones: {},
    nextId: agents.length + 1,
    nextEvent: 1,
    weather: "clear",
    weatherLeft: 5,
    rngState: rng.state(),
    playerPhase: "observer",
    playerIntent: "kin",
    playerOverride: null,
    lifeLog: [],
    pastLives: [],
    lastVignetteBucket: -1,
    nextBirthDay: 120,
    yearMarks: [],
    extinctNoted: false,
  };

  pushChronicle(world, {
    title: "睁开眼",
    detail: "没有村庄，没有田，也没有谁规定该怎样活。八个人站在土地上。河里有水，远处有树，脚下的植物还没有名字。",
    kind: "world",
    agentIds: agents.map((a) => a.id),
  });

  return world;
}

function findAnchor(tiles: Tile[]) {
  let best = { x: 4, y: 4, score: -1 };
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const t = tiles[y * W + x]!;
      if (t.biome !== "grass" && t.biome !== "forest") continue;
      let water = 0;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const n = tiles[(y + dy) * W + (x + dx)];
        if (n?.biome === "water") water++;
      }
      const score = water * 3 + t.fertility + t.plants / 80;
      if (water > 0 && score > best.score) best = { x, y, score };
    }
  }
  return best;
}

function collectSpots(tiles: Tile[], x: number, y: number, need: number) {
  const spots: { x: number; y: number }[] = [];
  for (let r = 0; r <= 6 && spots.length < need; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const b = tiles[ny * W + nx]!.biome;
        if (b === "water") continue;
        spots.push({ x: nx, y: ny });
      }
    }
  }
  return spots;
}

export function makeAgent(opts: {
  id: string;
  surname: string;
  given: string;
  sex: "f" | "m";
  traits: Traits;
  birthDay: number;
  x: number;
  y: number;
  hue: number;
  hunger?: number;
  energy?: number;
  health?: number;
  line?: string;
  parentIds?: string[];
}): Agent {
  const name = fullName(opts.surname, opts.given);
  return {
    id: opts.id,
    name,
    surname: opts.surname,
    given: opts.given,
    birthDay: opts.birthDay,
    sex: opts.sex,
    traits: opts.traits,
    hunger: opts.hunger ?? 25,
    energy: opts.energy ?? 75,
    health: opts.health ?? 90,
    x: opts.x,
    y: opts.y,
    food: 0,
    wood: 0,
    stone: 0,
    seeds: 0,
    knowledge: [],
    memories: opts.line ? [{ day: Math.max(0, opts.birthDay), text: opts.line, importance: 3, kind: "event" }] : [],
    relations: {},
    goal: "弄清身边有什么",
    parentIds: opts.parentIds ?? [],
    lastBirth: -9999,
    isPlayer: false,
    alive: true,
    lastText: "站在陌生的土地上，四处看。",
    meals: 0,
    experiments: 0,
    taught: 0,
    builds: 0,
    harvests: 0,
    shares: 0,
    steps: 0,
    childrenIds: [],
    hue: opts.hue,
    seenBiomes: [],
  };
}

export function pushChronicle(
  world: World,
  ev: Omit<World["chronicle"][number], "id" | "day"> & { day?: number },
) {
  world.chronicle.push({
    id: `c${world.nextEvent++}`,
    day: ev.day ?? world.day,
    title: ev.title,
    detail: ev.detail,
    kind: ev.kind,
    agentIds: ev.agentIds,
  });
  if (world.chronicle.length > 240) world.chronicle.shift();
}

export function pushNotice(world: World, text: string) {
  world.notices.push({ day: world.day, text });
  if (world.notices.length > 36) world.notices.shift();
}

export function unusedGiven(world: World, roll: () => number) {
  const used = new Set(world.agents.filter((a) => a.alive).map((a) => a.given));
  const pool = GIVEN.filter((g) => !used.has(g));
  const src = pool.length ? pool : GIVEN;
  return src[Math.floor(roll() * src.length)] ?? "宁";
}

export function namePools() {
  return { SURNAMES, GIVEN };
}
