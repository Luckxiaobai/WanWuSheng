import { act, adultCount } from "./decide.ts";
import {
  addTrust,
  bestShelterAt,
  chronicle,
  clamp,
  dateLabel,
  displayName,
  getTile,
  getTrust,
  hashSeed,
  idx,
  isWalkable,
  irnd,
  learn,
  living,
  manhattan,
  nearestPerson,
  personById,
  remember,
  rnd,
  seasonIndex,
  seasonName,
  yearOf,
} from "./helpers.ts";
import {
  MAP_H,
  MAP_W,
  type ArchiveEntry,
  type Epitaph,
  type KnowKey,
  type PendingChoice,
  type Person,
  type Terrain,
  type Tile,
  type World,
} from "./types.ts";

const SURNAMES = ["禾", "川", "石", "林", "柏", "芦", "岩", "泉", "杉", "野", "潭", "坡", "苇", "桐"];
const GIVEN = ["青", "慢", "南", "晚", "生", "望", "归", "宁", "远", "照", "深", "平", "知", "白", "秋", "澄", "直", "默", "朗", "迟", "工", "暖", "拾", "未"];

const ARCHETYPES: Array<[number, number, number, number, number, boolean]> = [
  [86, 28, 52, 44, 34, true],
  [32, 84, 58, 36, 62, true],
  [48, 36, 92, 84, 28, false],
  [40, 48, 30, 26, 90, true],
  [58, 44, 50, 88, 36, true],
  [90, 22, 34, 18, 48, false],
  [28, 74, 70, 60, 66, true],
  [64, 40, 42, 24, 30, false],
];

function emptyKnow(forage: boolean): Record<KnowKey, boolean> {
  return { forage, plant: false, camp: false, hut: false, stone: false };
}

function makeTile(terrain: Terrain): Tile {
  return {
    terrain,
    fertility: 0.4,
    moisture: 0.4,
    plants: 0,
    wood: 0,
    stone: 0,
    farm: 0,
    shelter: 0,
    cache: 0,
    traffic: 0,
  };
}

function hash2(seed: number, x: number, y: number) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function smooth(t: number) {
  return t * t * (3 - 2 * t);
}

function vnoise(seed: number, x: number, y: number) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const xf = x - x0;
  const yf = y - y0;
  const v00 = hash2(seed, x0, y0);
  const v10 = hash2(seed, x0 + 1, y0);
  const v01 = hash2(seed, x0, y0 + 1);
  const v11 = hash2(seed, x0 + 1, y0 + 1);
  const u = smooth(xf);
  const v = smooth(yf);
  return v00 + (v10 - v00) * u + (v01 + (v11 - v01) * u - (v00 + (v10 - v00) * u)) * v;
}

function fbm(seed: number, x: number, y: number) {
  let f = 0;
  let a = 0.55;
  let sum = 0;
  let xx = x;
  let yy = y;
  for (let i = 0; i < 4; i++) {
    f += a * vnoise(seed + i * 17, xx, yy);
    sum += a;
    a *= 0.5;
    xx *= 2.05;
    yy *= 2.05;
  }
  return f / sum;
}

function carveRiver(world: World) {
  let x = 3 + irnd(world, MAP_W - 6);
  for (let y = 0; y < MAP_H; y++) {
    x = clamp(x + irnd(world, 3) - 1, 1, MAP_W - 2);
    for (let dx = -1; dx <= 1; dx++) {
      const t = world.tiles[idx(x + dx, y)];
      if (!t) continue;
      if (dx === 0) {
        t.terrain = "water";
        t.plants = 0;
        t.wood = 0;
        t.fertility = 0;
        t.ford = y % 7 === 0;
      } else if (t.terrain !== "water") {
        t.terrain = "bank";
      }
    }
  }
}

function paintResources(world: World) {
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const t = world.tiles[idx(x, y)]!;
      if (t.terrain === "water") continue;
      const n = hash2(world.seed, x, y);
      if (t.terrain === "meadow") {
        t.fertility = 0.62 + n * 0.28;
        t.plants = 58 + n * 40;
        t.wood = 4 + n * 8;
        t.stone = n > 0.92 ? 4 : 0;
      } else if (t.terrain === "forest") {
        t.fertility = 0.4 + n * 0.2;
        t.plants = 28 + n * 28;
        t.wood = 55 + n * 35;
        t.stone = n > 0.85 ? 6 : 1;
      } else if (t.terrain === "hill") {
        t.fertility = 0.18 + n * 0.16;
        t.plants = 6 + n * 14;
        t.wood = 8 + n * 10;
        t.stone = 24 + n * 24;
      } else {
        t.fertility = 0.5 + n * 0.2;
        t.plants = 22 + n * 22;
        t.wood = 3 + n * 6;
        t.stone = 0;
      }
    }
  }
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const t = world.tiles[idx(x, y)]!;
      let near = 99;
      for (let dy = -4; dy <= 4 && near > 1; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const n = getTile(world, x + dx, y + dy);
          if (n?.terrain === "water") near = Math.min(near, Math.max(Math.abs(dx), Math.abs(dy)));
        }
      }
      if (near <= 1) t.moisture = Math.max(t.moisture, 0.9);
      else if (near === 2) t.moisture = Math.max(t.moisture, 0.72);
      else if (near <= 4) t.moisture = Math.max(t.moisture, 0.5);
      else t.moisture = Math.max(0.22, t.moisture);
    }
  }
}

function findStart(world: World) {
  let best = { x: 4, y: 4, s: -Infinity };
  for (let y = 2; y < MAP_H - 2; y++) {
    for (let x = 2; x < MAP_W - 2; x++) {
      const t = world.tiles[idx(x, y)]!;
      if (t.terrain !== "meadow" && t.terrain !== "bank") continue;
      let water = 0;
      let forest = 0;
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const n = getTile(world, x + dx, y + dy);
          if (!n) continue;
          if (n.terrain === "water" && Math.max(Math.abs(dx), Math.abs(dy)) <= 2) water = 1;
          if (n.terrain === "forest") forest = 1;
        }
      }
      const s = water * 40 + forest * 30 + t.plants * 0.2 - Math.abs(x - MAP_W / 2) * 0.2;
      if (s > best.s) best = { x, y, s };
    }
  }
  let forestNear = false;
  for (let dy = -5; dy <= 5 && !forestNear; dy++) {
    for (let dx = -5; dx <= 5; dx++) {
      if (getTile(world, best.x + dx, best.y + dy)?.terrain === "forest") forestNear = true;
    }
  }
  if (!forestNear) {
    for (const [dx, dy] of [
      [3, 0],
      [3, 1],
      [4, 0],
      [2, 2],
    ] as const) {
      const t = getTile(world, best.x + dx, best.y + dy);
      if (t && t.terrain !== "water") {
        t.terrain = "forest";
        t.wood = 70;
        t.plants = 36;
        t.fertility = 0.5;
      }
    }
  }
  return best;
}

function blankPerson(partial: Pick<Person, "id" | "surname" | "given" | "sex"> & Partial<Person>): Person {
  const name = displayName(partial);
  return {
    id: partial.id,
    name,
    surname: partial.surname,
    given: partial.given,
    sex: partial.sex,
    x: partial.x ?? 0,
    y: partial.y ?? 0,
    age: partial.age ?? 0,
    alive: true,
    hunger: partial.hunger ?? 30,
    energy: partial.energy ?? 80,
    warmth: partial.warmth ?? 74,
    health: partial.health ?? 86,
    curiosity: partial.curiosity ?? 40,
    caution: partial.caution ?? 40,
    kindness: partial.kindness ?? 40,
    sociability: partial.sociability ?? 40,
    craft: partial.craft ?? 40,
    food: partial.food ?? 0,
    wood: 0,
    stone: 0,
    seeds: 0,
    know: partial.know ?? emptyKnow(false),
    goal: "看看这片地方",
    motherId: partial.motherId,
    fatherId: partial.fatherId,
    partnerId: partial.partnerId,
    birthCooldown: 0,
    memories: [],
    daysStarving: 0,
    daysCold: 0,
    isPlayer: partial.isPlayer,
    intent: partial.intent,
    lifespan: partial.lifespan ?? 68,
    robe: partial.robe ?? 0,
    task: null,
    adultNoted: partial.age !== undefined && partial.age >= 16,
  };
}

export function createWorld(seedInput: string): World {
  const label = seedInput.trim() || String(Math.floor(Math.random() * 1e9));
  const seed = hashSeed(label) || 1;
  const world: World = {
    seed,
    seedLabel: label,
    rng: seed,
    day: 0,
    nextId: 1,
    nextEvent: 1,
    tiles: [],
    people: [],
    archive: [],
    bonds: {},
    chronicle: [],
    settlements: [],
    techs: [],
    playerId: null,
    awaitingBirth: false,
    pendingChoice: null,
    epitaph: null,
    lastFamineYear: -1,
    chime: 0,
    yearBirths: 0,
    yearDeaths: 0,
    firstQuarrel: false,
  };

  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const e = fbm(seed, x / 9, y / 9);
      const m = fbm(seed + 99, x / 7, y / 7);
      let terrain: Terrain = "meadow";
      if (e > 0.66) terrain = "hill";
      else if (m > 0.56 && e > 0.4) terrain = "forest";
      const tile = makeTile(terrain);
      tile.moisture = m;
      world.tiles.push(tile);
    }
  }
  carveRiver(world);
  paintResources(world);
  const start = findStart(world);

  const surnames = [...SURNAMES];
  const givens = [...GIVEN];
  for (let i = surnames.length - 1; i > 0; i--) {
    const j = irnd(world, i + 1);
    [surnames[i], surnames[j]] = [surnames[j]!, surnames[i]!];
  }
  for (let i = givens.length - 1; i > 0; i--) {
    const j = irnd(world, i + 1);
    [givens[i], givens[j]] = [givens[j]!, givens[i]!];
  }

  const sexes: Array<"f" | "m"> = ["f", "m", "f", "m", "m", "f", "f", "m"];
  for (let i = 0; i < 8; i++) {
    const arch = ARCHETYPES[i]!;
    const jitter = () => irnd(world, 11) - 5;
    const p = blankPerson({
      id: `p${world.nextId++}`,
      surname: surnames[i]!,
      given: givens[i]!,
      sex: sexes[i]!,
      x: clamp(start.x + (i % 3) - 1, 1, MAP_W - 2),
      y: clamp(start.y + Math.floor(i / 3) - 1, 1, MAP_H - 2),
      age: 18 + irnd(world, 16),
      curiosity: clamp(arch[0] + jitter(), 8, 96),
      caution: clamp(arch[1] + jitter(), 8, 96),
      kindness: clamp(arch[2] + jitter(), 8, 96),
      sociability: clamp(arch[3] + jitter(), 8, 96),
      craft: clamp(arch[4] + jitter(), 8, 96),
      know: emptyKnow(arch[5]),
      hunger: arch[5] ? 28 : 40,
      lifespan: 60 + irnd(world, 18),
      robe: i % 5,
    });
    if (!isWalkable(world, p.x, p.y)) {
      p.x = start.x;
      p.y = start.y;
    }
    world.people.push(p);
  }
  const people = world.people;
  const pairs: Array<[number, number, number]> = [
    [0, 2, 28],
    [3, 6, 24],
    [1, 4, 16],
    [5, 7, 12],
  ];
  for (let i = 0; i < people.length; i++) {
    for (let j = i + 1; j < people.length; j++) addTrust(world, people[i]!.id, people[j]!.id, 8);
  }
  for (const [a, b, t] of pairs) addTrust(world, people[a]!.id, people[b]!.id, t);

  const knowers = people.filter((p) => p.know.forage);
  if (knowers[0]) {
    world.techs.push({
      key: "forage",
      year: 1,
      byId: knowers[0].id,
      innate: true,
      taught: 0,
    });
  }
  chronicle(
    world,
    "origin",
    "世界还没有名字。八个会思考的人站在野地里。他们饿，也好奇，但并不是人人都知道什么能吃。",
    true,
  );
  for (const p of people) {
    if (p.know.forage) remember(world, p, "有些叶子可以吃。不是所有人都这么想。", "knowledge");
    else remember(world, p, "我知道自己需要食物，但还不敢确定哪些植物是安全的。", "knowledge");
  }
  return world;
}

function grow(world: World) {
  const season = seasonIndex(world.day);
  for (const t of world.tiles) {
    if (t.terrain === "water") continue;
    if (t.traffic > 0) t.traffic *= 0.997;
    let rate = season === 0 ? 1.7 : season === 1 ? 1.15 : season === 2 ? 0.62 : 0.2;
    const cap = t.terrain === "meadow" ? 100 : t.terrain === "forest" ? 68 : t.terrain === "bank" ? 52 : 24;
    if (t.plants < cap) {
      t.plants = Math.min(cap, t.plants + rate * t.fertility * (0.45 + t.moisture));
    }
    if (t.terrain === "forest" && t.wood < 88) t.wood += 0.12;
    if (t.farm > 0 && t.farm < 100) {
      if (season === 3 && t.moisture < 0.28 && t.fertility < 0.3) {
        const farmer = personById(world, t.farmerId);
        if (farmer) remember(world, farmer, "种子没能熬过这一季。");
        t.farm = 0;
        t.farmerId = undefined;
      } else {
        const base = season === 0 ? 3.1 : season === 1 ? 2.3 : season === 2 ? 1.05 : 0.55;
        const g = base * t.fertility * (0.35 + t.moisture);
        t.farm = Math.min(100, t.farm + g);
        if (t.farm >= 42 && t.farmerId) {
          const farmer = personById(world, t.farmerId);
          if (farmer && !farmer.know.plant) learn(world, farmer, "plant", "埋下去的种子长出来了。");
        }
      }
    }
  }
}

function drift(world: World, p: Person) {
  const season = seasonIndex(world.day);
  let hunger = season === 3 ? 4.3 : season === 2 ? 3.9 : 3.5;
  if (p.age < 8) hunger *= 0.62;
  else if (p.age > 55) hunger += 0.6;
  p.hunger = clamp(p.hunger + hunger, 0, 100);

  let warm = season === 3 ? -5.2 : season === 2 ? -1.1 : 2.2;
  if (p.age < 6) warm += 2.4;
  const cover = bestShelterAt(world, p.x, p.y, 1);
  if (season >= 2) {
    if (cover.level >= 2) warm += 7.2;
    else if (cover.level === 1) warm += 4.8;
  }
  p.warmth = clamp(p.warmth + warm, 0, 100);

  if (p.hunger >= 100) p.daysStarving++;
  else p.daysStarving = 0;

  if (p.warmth <= 10 && season === 3) {
    p.daysCold++;
    p.health -= 3.2;
  } else if (p.warmth > 42) {
    p.daysCold = 0;
  }

  if (p.hunger < 42 && p.warmth > 48 && p.health < 100) p.health = Math.min(100, p.health + 0.45);
  if (p.birthCooldown > 0) p.birthCooldown--;
}

function die(world: World, p: Person, cause: string) {
  if (!p.alive) return;
  p.alive = false;
  p.cause = cause;
  p.task = null;
  world.yearDeaths++;
  const born = Math.max(1, yearOf(world.day) - Math.floor(p.age));
  const entry: ArchiveEntry = {
    id: p.id,
    name: p.name,
    sex: p.sex,
    birthYear: born,
    deathYear: yearOf(world.day),
    age: Math.floor(p.age),
    x: p.x,
    y: p.y,
    motherId: p.motherId,
    fatherId: p.fatherId,
    partnerId: p.partnerId,
    cause,
    memories: p.memories.slice(0, 4),
    isPlayer: p.isPlayer,
    robe: p.robe,
  };
  world.archive.push(entry);
  if (p.partnerId) {
    const partner = personById(world, p.partnerId);
    if (partner && partner.partnerId === p.id) {
      partner.partnerId = undefined;
      remember(world, partner, `${p.name}不在了。`, "person", p.id);
    }
  }
  chronicle(world, "death", `${p.name}死于${cause}，${Math.floor(p.age)}岁。`, true);
  if (p.isPlayer) {
    world.pendingChoice = null;
    world.epitaph = makeEpitaph(world, p, cause, born);
  }
}

function makeEpitaph(world: World, p: Person, cause: string, birthYear: number): Epitaph {
  const discovered = world.techs.filter((t) => t.byId === p.id && !t.innate);
  const kids = [...world.people, ...world.archive].filter(
    (o) => o.id !== p.id && (o.motherId === p.id || o.fatherId === p.id),
  );
  let line = `${p.name}的日子结束了。野地不会因此停下。`;
  if (discovered.length) {
    line = `${p.name}留下过办法。只要还有人记得，那些办法就还在。`;
  } else if (kids.length) {
    line = `有人从${p.name}这里继续活下去。`;
  }
  return {
    name: p.name,
    years: Math.max(0, Math.floor(p.age)),
    cause,
    line,
    birthYear,
    deathYear: yearOf(world.day),
  };
}

function familyFeed(world: World) {
  for (const child of world.people) {
    if (!child.alive || child.age >= 12 || child.hunger < 46) continue;
    const parent =
      personById(world, child.motherId) ??
      personById(world, child.fatherId) ??
      nearestPerson(world, child, (o) => o.age >= 16 && o.kindness > 40, 2);
    if (!parent?.alive) continue;
    if (manhattan(parent.x, parent.y, child.x, child.y) > 2) continue;
    if (parent.hunger > 78) continue;
    child.hunger = Math.max(0, child.hunger - 16);
    parent.hunger = Math.min(100, parent.hunger + 5);
  }
}

function nameChild(world: World, surname: string) {
  for (let attempt = 0; attempt < 12; attempt++) {
    const given = GIVEN[irnd(world, GIVEN.length)]!;
    const name = surname + given;
    const taken = world.people.some((p) => p.name === name) || world.archive.some((p) => p.name === name);
    if (!taken) return { surname, given, name };
  }
  const given = GIVEN[irnd(world, GIVEN.length)]! + world.nextId;
  return { surname, given, name: surname + given };
}

function giveBirth(world: World, mother: Person) {
  const fatherId = mother.otherParentId;
  const father = personById(world, fatherId);
  const surname = rnd(world) < 0.5 ? mother.surname : (father?.surname ?? mother.surname);
  const named = nameChild(world, surname);
  const mix = (a: number, b: number) => clamp(a * 0.25 + b * 0.25 + rnd(world) * 70, 8, 96);
  const child = blankPerson({
    id: `p${world.nextId++}`,
    surname: named.surname,
    given: named.given,
    sex: rnd(world) < 0.5 ? "f" : "m",
    x: mother.x,
    y: mother.y,
    age: 0,
    hunger: 18,
    energy: 70,
    warmth: 68,
    health: 80,
    curiosity: mix(mother.curiosity, father?.curiosity ?? 50),
    caution: mix(mother.caution, father?.caution ?? 50),
    kindness: mix(mother.kindness, father?.kindness ?? 50),
    sociability: mix(mother.sociability, father?.sociability ?? 50),
    craft: mix(mother.craft, father?.craft ?? 50),
    know: emptyKnow(false),
    motherId: mother.id,
    fatherId: father?.id,
    lifespan: 58 + irnd(world, 20),
    robe: irnd(world, 5),
  });
  child.name = named.name;
  const playerBorn = world.awaitingBirth && !living(world).some((p) => p.isPlayer);
  if (playerBorn) {
    child.isPlayer = true;
    world.playerId = child.id;
    world.awaitingBirth = false;
    chronicle(
      world,
      "player",
      `你降生了，名字是${child.name}。${mother.name}${father ? `与${father.name}` : ""}是你的父母。`,
      true,
    );
    world.chime++;
  } else {
    chronicle(
      world,
      "birth",
      `${mother.name}${father ? `与${father.name}` : ""}的孩子出生了，取名${child.name}。`,
      true,
    );
  }
  remember(world, mother, `${child.name}出生了。`, "person", child.id);
  if (father) remember(world, father, `${child.name}出生了。`, "person", child.id);
  mother.pregnantDays = undefined;
  mother.otherParentId = undefined;
  mother.birthCooldown = 220;
  mother.hunger = Math.min(100, mother.hunger + 12);
  world.people.push(child);
  world.yearBirths++;
}

function conceptions(world: World) {
  const pop = living(world).length;
  const cap = Math.min(22, 8 + adultCount(world));
  for (const p of world.people) {
    if (!p.alive || p.sex !== "f" || p.pregnantDays === undefined) continue;
    p.pregnantDays++;
    if (p.pregnantDays >= 100) giveBirth(world, p);
  }
  if (pop >= cap) return;
  for (const p of [...world.people]) {
    if (!p.alive || p.sex !== "f" || p.pregnantDays !== undefined) continue;
    if (p.age < 18 || p.age > 46 || p.birthCooldown > 0 || p.hunger > 70) continue;
    const partner = personById(world, p.partnerId);
    if (!partner?.alive || partner.age < 16 || partner.hunger > 78) continue;
    if (manhattan(p.x, p.y, partner.x, partner.y) > 2) continue;
    if (partner.sex === "f" && partner.id < p.id) continue;
    if (partner.pregnantDays !== undefined) continue;
    if (getTrust(world, p.id, partner.id) < 55) continue;
    const chance = pop < 8 ? 0.02 : pop < 14 ? 0.01 : 0.004;
    if (rnd(world) < chance) {
      p.pregnantDays = 0;
      p.otherParentId = partner.id;
      chronicle(world, "bond", `${p.name}与${partner.name}在等待一个孩子。`, true);
      remember(world, p, `我和${partner.name}在等一个孩子。`, "person", partner.id);
    }
  }
}

function checkDeaths(world: World) {
  for (const p of world.people) {
    if (!p.alive) continue;
    if (p.daysStarving >= 6) die(world, p, "饥饿");
    else if (p.health <= 0) die(world, p, p.daysCold > 2 ? "严寒" : "生病");
    else if (p.age >= p.lifespan) die(world, p, "衰老");
  }
  world.people = world.people.filter((p) => p.alive);
}

function learnFromParents(world: World, p: Person) {
  if (p.age < 6 || p.age >= 16) return;
  if (world.day % 90 !== 0) return;
  const parent = personById(world, p.motherId) ?? personById(world, p.fatherId);
  if (!parent) return;
  const keys: KnowKey[] = ["forage", "plant", "camp", "hut", "stone"];
  for (const key of keys) {
    if (parent.know[key] && !p.know[key] && rnd(world) < 0.55) {
      learn(world, p, key, `在${parent.name}身边看着学会的。`);
      break;
    }
  }
}

function noteAdulthood(world: World, p: Person) {
  if (p.adultNoted || p.age < 16) return;
  p.adultNoted = true;
  chronicle(world, "grow", `${p.name}十六岁了，开始自己决定要做什么。`, false);
  remember(world, p, "我不再只是跟着大人走。");
}

function updateSettlements(world: World) {
  if (world.day % 12 !== 0) return;
  const huts: Array<{ x: number; y: number }> = [];
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      if (world.tiles[idx(x, y)]!.shelter > 0) huts.push({ x, y });
    }
  }
  const used = new Set<number>();
  for (let i = 0; i < huts.length; i++) {
    if (used.has(i)) continue;
    const group = [huts[i]!];
    used.add(i);
    for (let j = i + 1; j < huts.length; j++) {
      if (used.has(j)) continue;
      if (group.some((g) => manhattan(g.x, g.y, huts[j]!.x, huts[j]!.y) <= 5)) {
        group.push(huts[j]!);
        used.add(j);
      }
    }
    if (group.length < 2) continue;
    const cx = Math.round(group.reduce((s, g) => s + g.x, 0) / group.length);
    const cy = Math.round(group.reduce((s, g) => s + g.y, 0) / group.length);
    const peopleHere = living(world).filter((p) => manhattan(p.x, p.y, cx, cy) <= 5);
    if (peopleHere.length < 3) continue;
    if (world.settlements.some((s) => manhattan(s.x, s.y, cx, cy) <= 7)) continue;
    const founder = peopleHere.slice().sort((a, b) => b.age - a.age)[0]!;
    let water = false;
    let forest = false;
    let hill = false;
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const t = getTile(world, cx + dx, cy + dy);
        if (!t) continue;
        if (t.terrain === "water") water = true;
        if (t.terrain === "forest") forest = true;
        if (t.terrain === "hill") hill = true;
      }
    }
    const base = water ? "河湾" : forest ? "林缘" : hill ? "石坡" : "草甸";
    let name = founder.surname + base;
    const taken = new Set(world.settlements.map((s) => s.name));
    if (taken.has(name)) name = "上" + name;
    if (taken.has(name)) name = "外" + base + world.settlements.length;
    world.settlements.push({
      id: `s${world.settlements.length + 1}`,
      name,
      x: cx,
      y: cy,
      year: yearOf(world.day),
      founderId: founder.id,
    });
    chronicle(world, "settle", `人们开始长期留在同一处，这里被叫做${name}。`, true);
    world.chime++;
    remember(world, founder, `${name}是大家留下来的地方。`);
  }
}

function yearPulse(world: World) {
  if (world.day === 0 || world.day % 360 !== 0) return;
  const y = yearOf(world.day) - 1;
  const n = living(world).length;
  const plant = living(world).filter((p) => p.know.plant).length;
  const settle = world.settlements.length
    ? `聚落：${world.settlements.map((s) => s.name).join("、")}。`
    : "还没有稳定的聚落。";
  chronicle(
    world,
    "year",
    `第 ${y} 年结束。活着的人有 ${n}。这一年出生 ${world.yearBirths}，死去 ${world.yearDeaths}。懂得种植的有 ${plant} 人。${settle}`,
    true,
  );
  world.yearBirths = 0;
  world.yearDeaths = 0;
}

function famine(world: World) {
  if (world.day % 30 !== 0) return;
  const folks = living(world);
  if (folks.length < 4) return;
  const avg = folks.reduce((s, p) => s + p.hunger, 0) / folks.length;
  const y = yearOf(world.day);
  if (avg > 74 && world.lastFamineYear !== y) {
    world.lastFamineYear = y;
    chronicle(world, "famine", "这一阵子，吃的东西不够。有人开始走得更远。", true);
  }
}

function situationPrompt(world: World, p: Person) {
  const season = seasonName(world.day);
  const bits: string[] = [];
  if (season === "冬") bits.push("这一季很冷");
  else if (season === "春") bits.push("土地又开始长东西");
  else if (season === "秋") bits.push("能吃的植物在变少");
  else bits.push("日子很长");
  if (p.hunger > 60) bits.push("你常常觉得饿");
  const parent = personById(world, p.motherId) ?? personById(world, p.fatherId);
  if (parent && p.age < 18 && manhattan(parent.x, parent.y, p.x, p.y) < 8) bits.push(`${parent.name}还在附近`);
  else if (p.age < 16) bits.push("身边没有一直带着你的人");
  const partner = personById(world, p.partnerId);
  if (partner) bits.push(`${partner.name}和你生活在一起`);
  if (p.pregnantDays !== undefined) bits.push("你在等一个孩子");
  return `${bits.join("，")}。这一季你更想怎样过？`;
}

function maybeChoice(world: World, fine: boolean) {
  if (!fine || world.pendingChoice || world.epitaph) return;
  if (world.day % 90 !== 0 || world.day === 0) return;
  const p = world.people.find((o) => o.isPlayer && o.alive);
  if (!p || p.age < 3) return;
  type Opt = { id: string; label: string; detail: string; score: number };
  const options: Opt[] = [];
  const parent = personById(world, p.motherId) ?? personById(world, p.fatherId);
  if (parent?.alive && p.age < 16) {
    options.push({
      id: "follow",
      label: `跟着${parent.name}`,
      detail: "这一季不走远",
      score: 40 + (p.age < 8 ? 20 : 0),
    });
  }
  if (p.age < 12) {
    options.push({ id: "watchland", label: "看土地和植物", detail: "把好奇留下来", score: 28 });
  }
  if (p.age >= 6) {
    const teacher = nearestPerson(
      world,
      p,
      (o) => {
        if (o.age < 16) return false;
        if (manhattan(o.x, o.y, p.x, p.y) > 8 && o.id !== p.motherId && o.id !== p.fatherId) return false;
        return (["forage", "plant", "camp", "hut", "stone"] as const).some((k) => o.know[k] && !p.know[k]);
      },
      10,
    );
    if (teacher) {
      options.push({
        id: `learn:${teacher.id}`,
        label: `向${teacher.name}学`,
        detail: "只学对方真的会的事",
        score: 36,
      });
    }
    options.push({ id: "help", label: "去找吃的", detail: "跟着肚子走", score: p.hunger > 50 ? 48 : 18 });
  }
  if (p.age >= 12) {
    options.push({ id: "explore", label: "往远处走走", detail: "看看没人常去的地方", score: 24 + p.curiosity * 0.15 });
    options.push({ id: "bond", label: "多和人相处", detail: "关系要靠日子攒", score: 20 + p.sociability * 0.12 });
    options.push({ id: "build", label: "准备遮蔽", detail: "先找木头，再动手", score: seasonIndex(world.day) >= 2 ? 34 : 16 });
  }
  if (p.age >= 18) {
    options.push({ id: "stay", label: "在熟悉的地方住下", detail: "把家放在这里", score: 22 });
    options.push({ id: "leave", label: "离开现在的住处", detail: "家可以是下一处", score: 18 });
    options.push({ id: "quiet", label: "想过得安稳些", detail: "不一定要成为重要的人", score: 20 });
    options.push({ id: "farm", label: "把力气用在土地上", detail: "有种子就种，没有就去找", score: p.know.plant ? 30 : 14 });
  }
  options.sort((a, b) => b.score - a.score);
  const picked = options.slice(0, 3);
  if (!picked.length) return;
  const choice: PendingChoice = {
    prompt: situationPrompt(world, p),
    options: picked.map(({ id, label, detail }) => ({ id, label, detail })),
  };
  world.pendingChoice = choice;
}

export function applyChoice(world: World, optionId: string) {
  const p = world.people.find((o) => o.isPlayer && o.alive);
  world.pendingChoice = null;
  if (!p) return;
  const [kind, arg] = optionId.split(":");
  p.task = null;
  if (kind === "follow") {
    p.intent = "follow";
    remember(world, p, "这一季我决定跟着家人。");
  } else if (kind === "watchland") {
    p.intent = "explore";
    p.curiosity = Math.min(100, p.curiosity + 6);
    remember(world, p, "我蹲下来看过土地。");
  } else if (kind === "learn" && arg) {
    const teacher = personById(world, arg);
    const keys: KnowKey[] = ["forage", "plant", "camp", "hut", "stone"];
    const key = teacher ? keys.find((k) => teacher.know[k] && !p.know[k]) : undefined;
    if (teacher?.alive && key && manhattan(teacher.x, teacher.y, p.x, p.y) <= 10) {
      learn(world, p, key, `${teacher.name}教的。`);
      addTrust(world, p.id, teacher.id, 8);
      remember(world, teacher, `${p.name}向我学东西。`, "person", p.id);
    } else {
      remember(world, p, "我想学，可是没能学成。");
    }
    p.intent = "follow";
  } else if (kind === "help" || kind === "farm") {
    p.intent = kind === "farm" ? "farm" : "forage";
    remember(world, p, kind === "farm" ? "我想把力气用在土地上。" : "我决定先去找吃的。");
  } else if (kind === "explore" || kind === "leave") {
    p.intent = "explore";
    if (kind === "leave") {
      p.homeX = undefined;
      p.homeY = undefined;
      remember(world, p, "我离开了原来休息的地方。");
    } else remember(world, p, "我想看看更远的地方。");
  } else if (kind === "bond") {
    p.intent = "bond";
    remember(world, p, "我想多和人待在一起。");
  } else if (kind === "build") {
    p.intent = "build";
    remember(world, p, "我想做一处能挡风的地方。");
  } else if (kind === "quiet" || kind === "stay") {
    p.intent = "quiet";
    const near = world.settlements
      .slice()
      .sort((a, b) => manhattan(a.x, a.y, p.x, p.y) - manhattan(b.x, b.y, p.x, p.y))[0];
    if (kind === "stay") {
      p.homeX = near && manhattan(near.x, near.y, p.x, p.y) < 8 ? near.x : p.x;
      p.homeY = near && manhattan(near.x, near.y, p.x, p.y) < 8 ? near.y : p.y;
      remember(world, p, "我决定在这里住下来。");
    } else remember(world, p, "我想过得安稳一点。");
  }
  p.goal = "按自己这一季的选择过日子";
}

export function stepDay(world: World, opts: { fine: boolean }) {
  if (world.epitaph && opts.fine) return;
  grow(world);
  for (const p of [...world.people]) {
    if (!p.alive) continue;
    p.age += 1 / 360;
    drift(world, p);
    if (!p.alive) continue;
    if (p.health <= 0 || p.daysStarving >= 6 || p.age >= p.lifespan) continue;
    act(world, p);
    learnFromParents(world, p);
    noteAdulthood(world, p);
  }
  familyFeed(world);
  conceptions(world);
  checkDeaths(world);
  updateSettlements(world);
  famine(world);
  maybeChoice(world, opts.fine);
  world.day += 1;
  yearPulse(world);
}

export function worldPulse(world: World) {
  const player = living(world).find((p) => p.isPlayer);
  if (player) {
    const d = dateLabel(world.day);
    return `你是${player.name}，${Math.floor(player.age)}岁。世界正处在第 ${d.year} 年的${d.season}。`;
  }
  if (world.awaitingBirth) {
    const pregnant = living(world).filter((p) => p.pregnantDays !== undefined);
    if (pregnant.length) return `${pregnant.map((p) => p.name).join("、")}正在等待生产。你会成为下一个孩子。`;
    return "你在等一场还没开始的出生。时间可以更快，世界不会为你单独怀孕。";
  }
  if (world.settlements.length) {
    return `${world.settlements.map((s) => s.name).join("、")}里有人长期住着。文明不是被放进去的。`;
  }
  if (world.techs.some((t) => t.key === "plant")) return "有人把种子埋进土里，并且看见它长出来了。";
  if (world.techs.some((t) => t.key === "camp" || t.key === "hut")) return "夜里开始有人留在同一个地方。";
  return "人们还在野地里找吃的。没有人规定他们下一步必须发明什么。";
}

export function innerVoice(world: World, p: Person) {
  const season = seasonIndex(world.day);
  if (!p.alive) return "这个人已经不在了。";
  if (p.age < 3) return "光、声音、体温。还没有可以讲出来的句子。";
  if (p.hunger > 78) return "肚子比任何想法都响。";
  if (!p.know.forage) return "我需要吃的，但还不敢确定草里哪些是安全的。";
  if (season === 3 && p.warmth < 42) return "风从衣服里面穿过去。得有个挡得住的地方。";
  if (p.pregnantDays !== undefined) return "我在等一个新的人。日子因此变慢了一点。";
  if (p.know.plant) return "种子埋对了地方，就会长出来。这件事我记住了。";
  let best: Person | undefined;
  let bt = -1;
  for (const o of living(world)) {
    if (o.id === p.id) continue;
    const t = getTrust(world, p.id, o.id);
    if (t > bt) {
      bt = t;
      best = o;
    }
  }
  if (best && bt > 40) return `我还会想起${best.name}。`;
  if (p.curiosity > 72) return "还没走过的地方，也许长着不一样的东西。";
  if (p.partnerId) {
    const partner = personById(world, p.partnerId);
    if (partner) return `${partner.name}和我是一起生活的人。`;
  }
  return "今天先把眼前的事做完。";
}

export { dateLabel, living, personById, yearOf };
