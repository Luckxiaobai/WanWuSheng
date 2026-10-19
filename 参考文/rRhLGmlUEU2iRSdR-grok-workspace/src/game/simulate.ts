import { makeAgent, pushChronicle, pushNotice, unusedGiven } from "./createWorld";
import {
  YEAR,
  ageYears,
  dateParts,
  findAgent,
  glance,
  inBounds,
  KNOWLEDGE,
  KNOWLEDGE_ORDER,
  living,
  manhattan,
  passable,
  seasonOf,
  tileIndex,
} from "./format";
import { clamp, makeRng, type Rng } from "./rng";
import type { Act, Agent, Biome, KnowledgeId, ScoredAct, Tile, World } from "./types";

const CARRY_FOOD = 8;

const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

const ACT_COPY: Record<Act, { label: string; detail: string; goal: string }> = {
  eat: { label: "吃一点", detail: "把身上的食物吃掉。", goal: "把肚子填上" },
  forage: { label: "采集", detail: "走向植物多的地方，摘能带得走的。", goal: "寻找能吃的东西" },
  wood: { label: "捡树枝", detail: "去林地收集可以搭建的材料。", goal: "收集树枝" },
  stone: { label: "捡石块", detail: "到坡地上找能用的石头。", goal: "收集石块" },
  rest: { label: "休息", detail: "停下来恢复体力。有屋子会好得多。", goal: "休息" },
  explore: { label: "探索", detail: "往人迹少的地方走。", goal: "看看远处" },
  plant: { label: "播种", detail: "把一颗种子按进泥土。", goal: "试着把种子种下" },
  tend: { label: "照看田", detail: "回到长着苗的那一块地。", goal: "照看种下的东西" },
  build: { label: "搭屋子", detail: "用六份树枝搭一处能挡风的地方。", goal: "搭一个能挡风的地方" },
  store: { label: "做储藏", detail: "用四份树枝做一处放食物的地方。", goal: "做一个能放食物的地方" },
  deposit: { label: "存食物", detail: "把多余的食物放进储藏处。", goal: "把多余的食物收好" },
  withdraw: { label: "取食物", detail: "从储藏处取一份食物。", goal: "去取存着的食物" },
  social: { label: "靠近别人", detail: "走到另一个人旁边，说话或分享。", goal: "去找人" },
  care: { label: "照看孩子", detail: "走到孩子身边，把吃的分给他们。", goal: "照看孩子" },
  follow: { label: "跟上家人", detail: "小的时候，跟在父母旁边。", goal: "待在家人身边" },
  craft: { label: "做石器", detail: "把石片绑到木柄上。", goal: "试着把石头绑到木头上" },
};

const SETTLEMENTS = ["青野", "沿河", "木下", "石湾", "暖岸", "双树", "谷口", "风坪", "慢滩", "柏荫"];

export function stepDay(world: World) {
  const rng = makeRng(world.rngState);
  tickWeather(world, rng);
  grow(world, rng);
  const ids = living(world).map((a) => a.id);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    const tmp = ids[i]!;
    ids[i] = ids[j]!;
    ids[j] = tmp;
  }
  for (const id of ids) {
    const agent = findAgent(world, id);
    if (!agent?.alive) continue;
    const cause = applyNeeds(world, agent);
    if (cause) {
      die(world, agent, cause);
      continue;
    }
    if (mustFeed(world, agent)) {
      doCare(world, agent);
      continue;
    }
    const years = ageYears(agent, world.day);
    const seasonNow = seasonOf(world.day);
    const exposed =
      years >= 4 &&
      !isSheltered(world, agent) &&
      (seasonNow === "winter" || world.weather === "frost" || world.weather === "storm");
    if (!agent.isPlayer && agent.food > 0 && agent.hunger > 46) {
      perform(world, agent, "eat", rng);
      continue;
    }
    if (!agent.isPlayer && agent.food === 0 && agent.hunger > 36 && storeWithFood(world, agent)) {
      perform(world, agent, "withdraw", rng);
      continue;
    }
    if (!agent.isPlayer && years >= 3 && agent.energy < 12) {
      perform(world, agent, "rest", rng);
      continue;
    }
    if (!agent.isPlayer && exposed && agent.health < 78 && agent.hunger < 55 && (agent.food > 0 || !storeWithFood(world, agent))) {
      perform(world, agent, "rest", rng);
      continue;
    }
    const scored = scoreActs(world, agent);
    let act: Act | null = null;
    if (agent.isPlayer && world.playerOverride && scored.some((s) => s.act === world.playerOverride)) {
      act = world.playerOverride;
      world.playerOverride = null;
    } else if (scored.length) {
      act = pickWeighted(scored, rng);
    }
    if (!act) {
      perform(world, agent, "rest", rng);
    } else {
      perform(world, agent, act, rng);
    }
  }
  conceive(world, rng);
  deliver(world, rng);
  maybeVignette(world, rng);
  for (const t of world.tiles) t.traffic *= 0.992;
  const parts = dateParts(world.day);
  if (world.day > 0 && parts.doy === 0) {
    const g = glance(world);
    world.yearMarks.push({
      year: parts.year - 1,
      pop: g.pop,
      huts: g.huts,
      farms: g.farms,
      known: g.known,
    });
    if (world.yearMarks.length > 40) world.yearMarks.shift();
  }
  if (living(world).length === 0 && !world.extinctNoted) {
    world.extinctNoted = true;
    pushChronicle(world, {
      title: "土地安静了",
      detail: "最后一个还在走动的人也停下了。风还在，植物还会长，只是暂时没有人记住它们。",
      kind: "crisis",
      agentIds: [],
    });
  }
  world.day += 1;
  world.rngState = rng.state();
}

export function stepDays(world: World, n: number) {
  for (let i = 0; i < n; i++) {
    if (living(world).length === 0) break;
    stepDay(world);
  }
}

export function scoreActs(world: World, agent: Agent): ScoredAct[] {
  const y = ageYears(agent, world.day);
  const season = seasonOf(world.day);
  const intent = agent.isPlayer && y >= 6 ? world.playerIntent : null;
  const boost = (act: Act, base: number) => {
    if (!intent || base <= 0) return base;
    const favored: Record<typeof intent, Act[]> = {
      kin: ["care", "follow", "rest", "social"],
      forage: ["forage", "eat", "withdraw"],
      explore: ["explore"],
      work: ["wood", "stone", "build", "plant", "tend", "deposit", "store", "craft"],
      social: ["social", "care"],
      study: ["plant", "explore", "craft", "stone"],
      share: ["social", "deposit", "care"],
    };
    return favored[intent].includes(act) ? base * 2.7 : base * 0.62;
  };
  const opts: ScoredAct[] = [];
  const add = (act: Act, w: number) => {
    const weight = boost(act, w);
    if (weight > 0.8) {
      const copy = ACT_COPY[act];
      opts.push({ act, w: weight, label: copy.label, detail: copy.detail });
    }
  };

  if (y < 6) {
    const parent = agent.parentIds
      .map((id) => findAgent(world, id))
      .find((p) => p?.alive && manhattan(agent.x, agent.y, p.x, p.y) <= 6);
    add("follow", parent ? 48 : 8);
    add("rest", 12 + (100 - agent.energy) * 0.2);
    if (agent.food > 0 && agent.hunger > 24) add("eat", 30 + agent.hunger);
    if (!parent && agent.hunger > 28) add("forage", 18 + agent.hunger * 0.4);
    return opts;
  }

  if (agent.food > 0 && agent.hunger > 26) add("eat", 8 + agent.hunger * 1.15);
  if (agent.hunger > 22) add("forage", 6 + agent.hunger * (y < 8 ? 0.55 : 1) + agent.traits.diligence * 5);
  if (agent.energy < 18) add("rest", 70);
  else if (agent.energy < 48 || agent.health < 45) {
    add("rest", (52 - agent.energy) * 0.85 + agent.traits.caution * 10 + (agent.health < 45 ? 18 : 0));
  }

  const youngChild = hungryChild(world, agent);
  if (youngChild) add("care", 22 + youngChild.hunger * 0.35 + agent.traits.warmth * 16 + agent.traits.generosity * 10);

  if (agent.hunger < 78 && agent.energy > 18 && y >= 6) {
    const exposed = (season === "winter" || world.weather === "frost") && !isSheltered(world, agent);
    if (!exposed) {
      add("explore", agent.traits.curiosity * 26 * (agent.hunger > 62 ? 0.28 : 1) * (y < 12 ? 0.7 : 1) * (season === "winter" ? 0.25 : 1));
    }
  }

  if ((season === "winter" || world.weather === "frost" || world.weather === "storm") && !isSheltered(world, agent) && y >= 3) {
    add("rest", 42 + (100 - agent.health) * 0.25);
  }

  if (agent.seeds > 0 && y >= 8 && agent.hunger < 62 && season !== "winter" && canPlantTileNear(world, agent)) {
    const known = agent.knowledge.includes("planting");
    add("plant", known ? 6 + agent.traits.diligence * 7 : agent.traits.curiosity * 9);
  }
  if (y >= 8 && ownOrClaimFarm(world, agent)) add("tend", 10 + agent.traits.diligence * 14);

  if (agent.wood < 8 && y >= 8) {
    add(
      "wood",
      8 +
        agent.traits.diligence * 8 +
        agent.traits.caution * 6 +
        (season === "autumn" || season === "winter" ? 10 : 0) +
        (agent.knowledge.includes("shelter") || countStructures(world, "hut") === 0 ? 8 : 0),
    );
  }
  if (agent.traits.curiosity > 0.45 && agent.stone < 4 && y >= 10) add("stone", agent.traits.curiosity * 12);

  const shelterNear = nearestStructure(world, agent, "hut", 3);
  const huts = countStructures(world, "hut");
  const hutCap = Math.max(2, Math.ceil(living(world).length / 2));
  if (agent.wood >= 6 && y >= 10 && huts === 0) {
    add("build", 32 + agent.traits.caution * 12);
  } else if (agent.wood >= 6 && y >= 12 && !shelterNear && huts < hutCap) {
    const known = agent.knowledge.includes("shelter");
    const pressure = season === "winter" ? 34 : season === "autumn" ? 20 : 5;
    add("build", known ? 12 + pressure : agent.traits.caution * pressure + agent.traits.curiosity * 8);
  }

  const storeNear = nearestStructure(world, agent, "store", 7);
  if (agent.wood >= 4 && y >= 14 && agent.knowledge.includes("shelter") && !storeNear) {
    add("store", agent.knowledge.includes("storage") ? 14 + agent.traits.diligence * 8 : agent.traits.diligence * 12);
  }
  if (agent.food >= 5 && agent.hunger < 40 && storeNear && y >= 8) add("deposit", 8 + agent.traits.diligence * 8 + agent.traits.caution * 4);
  if (agent.food === 0 && agent.hunger > 45 && storeWithFood(world, agent)) add("withdraw", 20 + agent.hunger * 0.4);

  if (
    y >= 12 &&
    agent.stone >= 2 &&
    agent.wood >= 1 &&
    !agent.knowledge.includes("stone_tools") &&
    (agent.knowledge.includes("shelter") || agent.traits.curiosity > 0.7)
  ) {
    add("craft", agent.traits.curiosity * 20 + 4);
  }

  if (y >= 4) add("social", agent.traits.warmth * 26 * (agent.hunger > 72 ? 0.25 : 1) * (y < 8 ? 0.45 : 1));

  return opts;
}

function pickWeighted(opts: ScoredAct[], rng: Rng) {
  let total = 0;
  for (const o of opts) total += o.w;
  let r = rng.next() * total;
  for (const o of opts) {
    r -= o.w;
    if (r <= 0) return o.act;
  }
  return opts[opts.length - 1]!.act;
}

function perform(world: World, agent: Agent, act: Act, rng: Rng) {
  agent.goal = ACT_COPY[act].goal;
  switch (act) {
    case "eat":
      return doEat(world, agent);
    case "forage":
      return doForage(world, agent, rng);
    case "wood":
      return doGather(world, agent, "wood", rng);
    case "stone":
      return doGather(world, agent, "stone", rng);
    case "rest":
      return doRest(world, agent);
    case "explore":
      return doExplore(world, agent, rng);
    case "plant":
      return doPlant(world, agent, rng);
    case "tend":
      return doTend(world, agent);
    case "build":
      return doBuild(world, agent, rng);
    case "store":
      return doStore(world, agent);
    case "deposit":
      return doDeposit(world, agent);
    case "withdraw":
      return doWithdraw(world, agent);
    case "social":
      return doSocial(world, agent, rng);
    case "care":
      return doCare(world, agent);
    case "follow":
      return doFollow(world, agent);
    case "craft":
      return doCraft(world, agent);
  }
}

function doEat(world: World, agent: Agent) {
  if (agent.food <= 0) {
    agent.lastText = "想吃东西，可手里什么也没有。";
    return;
  }
  agent.food -= 1;
  agent.hunger = clamp(agent.hunger - 38, 0, 100);
  agent.health = clamp(agent.health + 3, 0, 100);
  agent.meals += 1;
  agent.lastText = "吃掉了一点东西，肚子安稳了一些。";
  maybeLearnEdible(world, agent);
}

function doForage(world: World, agent: Agent, rng: Rng) {
  const radius = ageYears(agent, world.day) < 8 ? 6 : 10;
  const here = world.tiles[tileIndex(world, agent.x, agent.y)]!;
  const hungryNow = agent.hunger > 40;
  const target =
    here.plants >= (hungryNow ? 4 : 10)
      ? { x: agent.x, y: agent.y }
      : searchNear(world, agent, radius, (t, d) => (t.plants > 6 ? t.plants - d * 3 : 0));
  if (!target) {
    doExplore(world, agent, rng);
    agent.goal = "寻找能吃的东西";
    agent.lastText = "附近的植物被摘稀了，只好再往外走。";
    return;
  }
  if (agent.x !== target.x || agent.y !== target.y) {
    const moved = stepToward(world, agent, target.x, target.y, rng);
    agent.lastText = moved ? "走向还有植物的地方。" : "河挡住了近路，只好沿着岸走。";
    return;
  }
  const tile = world.tiles[tileIndex(world, agent.x, agent.y)]!;
  if (tile.plants < 3) {
    agent.lastText = "这里的植物已经不多了。";
    return;
  }
  const tool = agent.knowledge.includes("stone_tools") ? 1.35 : 1;
  const young = ageYears(agent, world.day) < 12 ? 0.65 : 1;
  const take = Math.min(tile.plants, (8 + agent.traits.diligence * 7) * tool * young);
  tile.plants = Math.max(0, tile.plants - take);
  const gained = Math.max(1, Math.round(take / 7));
  addFood(agent, tile, gained);
  if (agent.seeds < 10 && rng.chance(0.35 + agent.traits.curiosity * 0.3)) agent.seeds += 1;
  agent.lastText = "摘到一些野生的果实和叶子。";
  if (agent.hunger > 32 && agent.food > 0) {
    agent.food -= 1;
    agent.hunger = clamp(agent.hunger - 36, 0, 100);
    agent.meals += 1;
    agent.health = clamp(agent.health + 1, 0, 100);
    agent.lastText = "摘下来就吃了一点。味道生，但肚子认它。";
    maybeLearnEdible(world, agent);
  }
}

function doGather(world: World, agent: Agent, kind: "wood" | "stone", rng: Rng) {
  const target =
    kind === "wood"
      ? searchNear(world, agent, 10, (t, d) => (t.wood > 0 ? t.wood + (t.biome === "forest" ? 4 : 0) - d * 0.8 : 0))
      : searchNear(world, agent, 10, (t, d) => (t.stone > 0 ? t.stone + (t.biome === "hill" ? 3 : 0) - d : 0));
  if (!target) {
    agent.lastText = kind === "wood" ? "附近没有还能折的树枝。" : "附近没有合适的石头。";
    doExplore(world, agent, rng);
    return;
  }
  if (agent.x !== target.x || agent.y !== target.y) {
    stepToward(world, agent, target.x, target.y, rng);
    agent.lastText = kind === "wood" ? "往林地走，想找树枝。" : "往坡上走，想找石头。";
    return;
  }
  const tile = world.tiles[tileIndex(world, agent.x, agent.y)]!;
  if (kind === "wood") {
    if (tile.wood <= 0) {
      agent.lastText = "这棵树下已经没有能用的枝子。";
      return;
    }
    const n = Math.min(tile.wood, agent.knowledge.includes("stone_tools") ? 2 : 1, 10 - agent.wood);
    if (n <= 0) {
      agent.lastText = "树枝已经扛不动了。";
      return;
    }
    tile.wood -= n;
    agent.wood += n;
    agent.lastText = "折下树枝，扛在肩上。";
  } else {
    if (tile.stone <= 0 || agent.stone >= 6) {
      agent.lastText = agent.stone >= 6 ? "石头已经够用。" : "石头被捡得差不多了。";
      return;
    }
    tile.stone -= 1;
    agent.stone += 1;
    agent.lastText = "捡起一块石头，在手里掂了掂。";
    remember(agent, world.day, "石头也许能做点别的，不只是躺在坡上。", 2, "knowledge");
  }
}

function doRest(world: World, agent: Agent) {
  const season = seasonOf(world.day);
  const harsh = season === "winter" || world.weather === "storm" || world.weather === "frost";
  if (harsh && !isSheltered(world, agent)) {
    const hut = nearestStructure(world, agent, "hut", 40);
    if (hut && (hut.x !== agent.x || hut.y !== agent.y)) {
      stepToward(world, agent, hut.x, hut.y, makeRng(world.rngState ^ agent.hue));
      agent.lastText = "天气不好，往能挡风的地方走。";
      return;
    }
  }
  const sheltered = isSheltered(world, agent);
  agent.energy = clamp(agent.energy + (sheltered ? 34 : 22), 0, 100);
  if (sheltered) agent.health = clamp(agent.health + 3, 0, 100);
  agent.hunger = clamp(agent.hunger + 2, 0, 100);
  agent.lastText = sheltered ? "在挡风的地方歇下来。" : "就地坐下。风还是吹得到。";
}

function doExplore(world: World, agent: Agent, rng: Rng) {
  const target = exploreTarget(world, agent, rng);
  if (!target) {
    doRest(world, agent);
    return;
  }
  stepToward(world, agent, target.x, target.y, rng);
  const tile = world.tiles[tileIndex(world, agent.x, agent.y)]!;
  if (!agent.seenBiomes.includes(tile.biome)) {
    agent.seenBiomes.push(tile.biome);
    const seen = biomeName(tile.biome);
    agent.lastText = `第一次走到这种地方：${seen}。`;
    remember(agent, world.day, `我见过${seen}。以后也许用得上。`, 3, "knowledge");
  } else {
    agent.lastText = "往人比较少去的方向走了走。";
  }
}

function doPlant(world: World, agent: Agent, rng: Rng) {
  if (agent.seeds <= 0) {
    agent.lastText = "想种点什么，可没有种子。";
    return;
  }
  const here = world.tiles[tileIndex(world, agent.x, agent.y)]!;
  if (!plantable(here)) {
    const target = searchNear(world, agent, 7, (t) => (plantable(t) ? 6 + t.fertility * 8 : 0));
    if (!target) {
      agent.lastText = "脚下的土不适合把种子埋进去。";
      return;
    }
    stepToward(world, agent, target.x, target.y, rng);
    agent.lastText = "在找一块愿意长东西的土。";
    return;
  }
  if (here.farm > 0 || here.structure !== "none") {
    agent.lastText = "这块地已经有东西了。";
    return;
  }
  agent.seeds -= 1;
  here.farm = 6;
  here.farmOwner = agent.id;
  agent.experiments += 1;
  const known = agent.knowledge.includes("planting");
  agent.lastText = known ? "又把一颗种子按进土里。" : "不知道会不会发芽，还是把种子埋了进去。";
  if (!known) {
    remember(agent, world.day, "我把种子埋进土里了。得等，才能知道这是不是白费。", 3, "event");
    pushNotice(world, `${agent.name}把一颗种子按进了土里。`);
  }
}

function doTend(world: World, agent: Agent) {
  const target = ownOrClaimFarm(world, agent);
  if (!target) {
    agent.lastText = "没有需要照看的苗。";
    return;
  }
  if (agent.x !== target.x || agent.y !== target.y) {
    stepToward(world, agent, target.x, target.y, makeRng(world.rngState + agent.x * 13 + agent.y));
    agent.lastText = "往那块地走。";
    return;
  }
  const tile = world.tiles[tileIndex(world, agent.x, agent.y)]!;
  if (!tile.farmOwner || !findAgent(world, tile.farmOwner)?.alive) tile.farmOwner = agent.id;
  tile.farm = Math.min(100, tile.farm + 3);
  agent.lastText = "蹲下去看了看苗，把旁边的杂草拨开。";
}

function doBuild(world: World, agent: Agent, rng: Rng) {
  if (agent.wood < 6) {
    agent.lastText = "树枝不够，屋子还搭不起来。";
    doGather(world, agent, "wood", rng);
    return;
  }
  const here = world.tiles[tileIndex(world, agent.x, agent.y)]!;
  if (!buildable(here)) {
    const target = searchNear(world, agent, 6, (t) => (buildable(t) ? 4 + t.fertility : 0));
    if (target) {
      stepToward(world, agent, target.x, target.y, rng);
      agent.lastText = "在找一块能把屋子放下的平地。";
    }
    return;
  }
  agent.wood -= 6;
  here.structure = "hut";
  here.structureOwner = agent.id;
  agent.homeX = agent.x;
  agent.homeY = agent.y;
  agent.builds += 1;
  const first = !agent.knowledge.includes("shelter");
  learn(world, agent, "shelter", "discover");
  agent.lastText = "把树枝弯起来，再盖上厚叶子。风小了一点。";
  remember(agent, world.day, "我搭了一个能挡风的地方。以后冷的时候可以回来。", 4, "knowledge");
  if (first && world.firsts.shelter?.agentId === agent.id) {
    pushChronicle(world, {
      title: "第一处遮蔽",
      detail: `${agent.name}用六捆树枝搭起一个低矮的棚。这不是谁教的，是风和夜晚逼出来的。`,
      kind: "discovery",
      agentIds: [agent.id],
    });
  } else {
    pushNotice(world, `${agent.name}又搭了一处能住人的地方。`);
  }
  maybeNameSettlement(world, agent);
}

function doStore(world: World, agent: Agent) {
  if (agent.wood < 4) {
    agent.lastText = "想做个放食物的地方，树枝不够。";
    return;
  }
  const here = world.tiles[tileIndex(world, agent.x, agent.y)]!;
  if (!buildable(here)) {
    agent.lastText = "这里放不下储藏的东西。";
    return;
  }
  agent.wood -= 4;
  here.structure = "store";
  here.structureOwner = agent.id;
  agent.builds += 1;
  const knew = agent.knowledge.includes("storage");
  learn(world, agent, "storage", "discover");
  agent.lastText = "清出一小块地，把能放食物的架子支好。";
  if (!knew && world.firsts.storage?.agentId === agent.id) {
    pushChronicle(world, {
      title: "开始储藏",
      detail: `${agent.name}不再把所有食物都带在身上。多出来的，可以留到更难的日子。`,
      kind: "discovery",
      agentIds: [agent.id],
    });
  } else {
    pushNotice(world, `${agent.name}做了一处储藏。`);
  }
}

function doDeposit(world: World, agent: Agent) {
  const target = nearestStructure(world, agent, "store", 8);
  if (!target) {
    agent.lastText = "没有地方可以存放。";
    return;
  }
  if (manhattan(agent.x, agent.y, target.x, target.y) > 1) {
    stepToward(world, agent, target.x, target.y, makeRng(world.rngState ^ 99));
    agent.lastText = "带着多余的食物，往存放的地方走。";
    return;
  }
  if (agent.food < 2) {
    agent.lastText = "自己都不够，先不存了。";
    return;
  }
  agent.food -= 1;
  const tile = world.tiles[tileIndex(world, target.x, target.y)]!;
  tile.stored += 1;
  agent.lastText = "留下一份食物，以备后面的日子。";
}

function doWithdraw(world: World, agent: Agent) {
  const target = storeWithFood(world, agent);
  if (!target) {
    agent.lastText = "存放处是空的。";
    return;
  }
  if (manhattan(agent.x, agent.y, target.x, target.y) > 0) {
    stepToward(world, agent, target.x, target.y, makeRng(world.rngState ^ 17));
    agent.lastText = "肚子空了，去取以前留下的食物。";
    return;
  }
  const tile = world.tiles[tileIndex(world, target.x, target.y)]!;
  if (tile.stored <= 0) return;
  tile.stored -= 1;
  agent.food += 1;
  agent.lastText = "从存放处拿了一份吃的。";
}

function doSocial(world: World, agent: Agent, rng: Rng) {
  const others = living(world).filter((a) => a.id !== agent.id);
  if (!others.length) {
    agent.lastText = "四周没有别人。";
    return;
  }
  others.sort((a, b) => {
    const sa = manhattan(agent.x, agent.y, a.x, a.y) - (agent.relations[a.id] ?? 0) * 0.08;
    const sb = manhattan(agent.x, agent.y, b.x, b.y) - (agent.relations[b.id] ?? 0) * 0.08;
    return sa - sb;
  });
  const other = others[0]!;
  if (manhattan(agent.x, agent.y, other.x, other.y) > 1) {
    stepToward(world, agent, other.x, other.y, rng);
    agent.lastText = `朝${other.name}的方向走。`;
    return;
  }
  const gain = 4 + agent.traits.warmth * 4;
  bump(agent, other, gain);
  bump(other, agent, gain * 0.8);
  const met = (agent.relations[other.id] ?? 0) < gain + 6;
  if (met) {
    remember(agent, world.day, `我认识了${other.name}。`, 3, "person");
    remember(other, world.day, `${agent.name}来跟我说话。`, 2, "person");
  }
  if (agent.hunger > 72 && other.hunger > 72 && agent.traits.generosity < 0.4 && other.traits.generosity < 0.45 && rng.chance(0.45)) {
    bump(agent, other, -10);
    bump(other, agent, -8);
    agent.lastText = `和${other.name}为了食物争执起来。谁也没让。`;
    other.lastText = `${agent.name}盯着剩下的吃的，话不好听。`;
    pushNotice(world, `${agent.name}和${other.name}为食物起了争执。`);
    remember(agent, world.day, `我和${other.name}吵了一架。肚子空的时候，人会变难。`, 3, "person");
    return;
  }
  if (agent.food >= 2 && other.hunger > agent.hunger + 12 && agent.traits.generosity > 0.42) {
    agent.food -= 1;
    other.food += 1;
    agent.shares += 1;
    bump(agent, other, 8);
    bump(other, agent, 10);
    agent.lastText = `把一份吃的分给了${other.name}。`;
    other.lastText = `${agent.name}把吃的分给了我。`;
    remember(other, world.day, `${agent.name}在我饿的时候分了食物。`, 4, "person");
    if (world.milestones.share == null) {
      world.milestones.share = world.day;
      pushChronicle(world, {
        title: "第一次分享",
        detail: `${agent.name}没有把食物独留下。${other.name}记住了这件事。`,
        kind: "bond",
        agentIds: [agent.id, other.id],
      });
    } else {
      pushNotice(world, `${agent.name}把食物分给了${other.name}。`);
    }
  } else if (!tryTeach(world, agent, other, rng)) {
    agent.lastText = `和${other.name}说了一会儿话。`;
  }
  if (!agent.partnerId && (agent.relations[other.id] ?? 0) > 36 && agent.traits.warmth > 0.45) {
    agent.partnerId = other.id;
  }
}

function doCare(world: World, agent: Agent) {
  const child = hungryChild(world, agent) ?? nearestOwnChild(world, agent);
  if (!child) {
    agent.lastText = "想照看孩子，可他们不在身边。";
    return;
  }
  if (manhattan(agent.x, agent.y, child.x, child.y) > 1) {
    stepToward(world, agent, child.x, child.y, makeRng(world.rngState ^ 3));
    agent.lastText = `去找${child.name}。`;
    return;
  }
  bump(agent, child, 3);
  bump(child, agent, 4);
  if (agent.food > 0 && child.hunger > 22) {
    agent.food -= 1;
    child.hunger = clamp(child.hunger - 30, 0, 100);
    child.health = clamp(child.health + 2, 0, 100);
    agent.shares += 1;
    agent.lastText = `喂了${child.name}一点。`;
    child.lastText = `${agent.name}喂了我。`;
    return;
  }
  if (child.hunger > 20 && ageYears(child, world.day) < 5) {
    child.hunger = clamp(child.hunger - 18, 0, 100);
    agent.hunger = clamp(agent.hunger + 4, 0, 100);
    child.health = clamp(child.health + 1, 0, 100);
    agent.lastText = `照看着${child.name}。`;
    child.lastText = `${agent.name}在身边。`;
    return;
  }
  agent.lastText = `在${child.name}旁边待着。`;
}

function doFollow(world: World, agent: Agent) {
  const parents = agent.parentIds.map((id) => findAgent(world, id)).filter((a): a is Agent => !!a && a.alive);
  const parent = parents.sort((a, b) => manhattan(agent.x, agent.y, a.x, a.y) - manhattan(agent.x, agent.y, b.x, b.y))[0];
  if (!parent) {
    doRest(world, agent);
    agent.lastText = "身边没有熟悉的人，只好待着。";
    return;
  }
  if (manhattan(agent.x, agent.y, parent.x, parent.y) > 1) {
    stepToward(world, agent, parent.x, parent.y, makeRng(world.rngState ^ 11));
    agent.lastText = `跟着${parent.name}。`;
  } else {
    agent.energy = clamp(agent.energy + 8, 0, 100);
    agent.lastText = `待在${parent.name}身边，看他们做事。`;
  }
}

function doCraft(world: World, agent: Agent) {
  if (agent.stone < 2 || agent.wood < 1) {
    agent.lastText = "想做工具，材料还不够。";
    return;
  }
  if (agent.knowledge.includes("stone_tools")) {
    agent.lastText = "已经有一件能用的石器。";
    return;
  }
  agent.stone -= 2;
  agent.wood -= 1;
  agent.experiments += 1;
  learn(world, agent, "stone_tools", "discover");
  agent.lastText = "石片绑上木柄之后，砍和挖都轻了一些。";
  remember(agent, world.day, "石头绑在木头上，就变成了手的延伸。", 4, "knowledge");
  if (world.firsts.stone_tools?.agentId === agent.id) {
    pushChronicle(world, {
      title: "第一件石器",
      detail: `${agent.name}把石片绑到木柄上。采集不再只靠手。`,
      kind: "discovery",
      agentIds: [agent.id],
    });
  }
}

function maybeLearnEdible(world: World, agent: Agent) {
  if (agent.knowledge.includes("edible")) return;
  const p = 0.18 + agent.traits.curiosity * 0.55 + Math.min(0.3, agent.meals * 0.08);
  const rng = makeRng((world.rngState ^ agent.hue ^ agent.meals) >>> 0);
  if (!rng.chance(p) && agent.meals < 4) {
    remember(agent, world.day, "我吃了一种野生的东西。还不敢确定下次能不能再吃。", 2, "event");
    return;
  }
  learn(world, agent, "edible", "discover");
  remember(agent, world.day, "这些野生的果实和叶子确实能吃。我可以告诉别人，也可以自己记住。", 4, "knowledge");
  if (world.firsts.edible?.agentId === agent.id) {
    pushChronicle(world, {
      title: "确认能吃",
      detail: `${agent.name}吃下野生的果实，肚子不再继续发空。这件事一旦被记住，就可以传给别人。`,
      kind: "discovery",
      agentIds: [agent.id],
    });
  } else {
    pushNotice(world, `${agent.name}确认了哪些植物能吃。`);
  }
}

function learn(world: World, agent: Agent, id: KnowledgeId, via: "discover" | "teach") {
  if (agent.knowledge.includes(id)) return;
  agent.knowledge.push(id);
  if (via === "discover" && !world.firsts[id]) {
    world.firsts[id] = { agentId: agent.id, day: world.day };
  }
}

function tryTeach(world: World, teacher: Agent, pupil: Agent, rng: Rng) {
  if ((teacher.relations[pupil.id] ?? 0) < 10 && teacher.traits.warmth < 0.75) return false;
  const unknown = KNOWLEDGE_ORDER.filter((k) => teacher.knowledge.includes(k) && !pupil.knowledge.includes(k));
  if (!unknown.length) return false;
  const kid = ageYears(pupil, world.day) < 16 ? 0.18 : 0;
  const chance = 0.22 + teacher.traits.warmth * 0.2 + pupil.traits.curiosity * 0.28 + teacher.traits.diligence * 0.1 + kid;
  if (!rng.chance(chance)) return false;
  const k = unknown[0]!;
  learn(world, pupil, k, "teach");
  teacher.taught += 1;
  const label = KNOWLEDGE[k].name;
  teacher.lastText = `把「${label}」讲给了${pupil.name}。`;
  pupil.lastText = `${teacher.name}教了我：${label}。`;
  remember(pupil, world.day, `${teacher.name}教我「${label}」。${KNOWLEDGE[k].blurb}`, 4, "knowledge");
  remember(teacher, world.day, `我把「${label}」教给了${pupil.name}。`, 2, "person");
  pushNotice(world, `${teacher.name}把「${label}」教给了${pupil.name}。`);
  bump(teacher, pupil, 5);
  bump(pupil, teacher, 6);
  return true;
}

function applyNeeds(world: World, agent: Agent) {
  const season = seasonOf(world.day);
  const y = ageYears(agent, world.day);
  let hungerGain = 5.1;
  if (season === "winter") hungerGain += 2.6;
  if (world.weather === "storm") hungerGain += 1;
  if (world.weather === "drought") hungerGain += 0.8;
  if (y < 3) hungerGain *= 0.42;
  else if (y < 6) hungerGain *= 0.68;
  else if (y > 66) hungerGain += 1;
  agent.hunger = clamp(agent.hunger + hungerGain, 0, 100);

  let energyLoss = 4.5;
  if (season === "winter") energyLoss += 2.5;
  if (world.weather === "storm") energyLoss += 2;
  if (y > 62) energyLoss += 1.6;
  agent.energy = clamp(agent.energy - energyLoss, 0, 100);

  let cause: string | null = null;
  if (agent.hunger >= 98) {
    agent.health -= 10;
    cause = "饥饿";
  } else if (agent.hunger > 88) {
    agent.health -= 4;
    cause = "饥饿";
  }
  const sheltered = isSheltered(world, agent);
  if (season === "winter" && !sheltered && y >= 4) {
    agent.health -= world.weather === "frost" ? 1.6 : 0.7;
    agent.energy = clamp(agent.energy - 1.2, 0, 100);
    cause = "寒冬";
  }
  if (world.weather === "storm" && !sheltered && y >= 6) {
    agent.health -= 0.65;
    cause = cause ?? "风暴";
  }
  if (y > 80) {
    agent.health -= 1.8;
    cause = "年老";
  } else if (y > 70) {
    agent.health -= 0.45;
    cause = cause ?? "年老";
  }
  if (agent.energy < 8) {
    agent.health -= 2;
    cause = cause ?? "衰竭";
  }
  if (agent.hunger < 40 && agent.energy > 50) agent.health = clamp(agent.health + 2.4, 0, 100);
  agent.health = clamp(agent.health, 0, 100);
  if (agent.health <= 0) return cause ?? "衰竭";
  return null;
}

function die(world: World, agent: Agent, cause: string) {
  agent.alive = false;
  agent.deathDay = world.day;
  agent.deathCause = cause;
  agent.goal = "已停下";
  agent.lastText = `因为${cause}，停止了呼吸。`;
  agent.bearing = undefined;
  if (world.milestones.death == null) world.milestones.death = world.day;
  pushChronicle(world, {
    title: `${agent.name}去世`,
    detail: `${agent.name}在${dateParts(world.day).label}离开，原因是${cause}。${agent.knowledge.length ? `留下的本事：${agent.knowledge.map((k) => KNOWLEDGE[k].name).join("、")}。` : "还没来得及把什么本事传下去。"}`,
    kind: "life",
    agentIds: [agent.id, ...agent.childrenIds, ...agent.parentIds],
  });
  for (const other of living(world)) {
    const bond = other.relations[agent.id] ?? 0;
    if (bond > 20 || other.parentIds.includes(agent.id) || agent.parentIds.includes(other.id) || other.partnerId === agent.id) {
      remember(other, world.day, `${agent.name}不在了。因为${cause}。`, bond > 40 ? 5 : 3, "person");
      other.health = clamp(other.health - (bond > 40 ? 4 : 1), 1, 100);
    }
  }
  if (agent.isPlayer) endPlayerLife(world, agent, cause);
}

function endPlayerLife(world: World, agent: Agent, cause: string) {
  const years = Math.max(0, Math.floor(ageYears(agent, world.day)));
  const summary = `${agent.name}活了${years}年，死于${cause}。${
    agent.knowledge.length ? `学会过${agent.knowledge.map((k) => KNOWLEDGE[k].name).join("、")}。` : "没有留下明确的技艺。"
  }${agent.childrenIds.length ? `有${agent.childrenIds.length}个孩子。` : "没有孩子。"}`;
  world.pastLives.push({
    name: agent.name,
    birthDay: agent.birthDay,
    deathDay: world.day,
    cause,
    summary,
  });
  world.lifeLog.push({ day: world.day, text: `你的这一生结束了。${summary}世界还在。` });
  world.playerPhase = "ended";
  pushNotice(world, `你所过的那一生结束了。${agent.name}死于${cause}。`);
}

function conceive(world: World, rng: Rng) {
  if (world.day < world.nextBirthDay) return;
  const pop = living(world).length;
  if (pop >= 12 || pop < 2) return;
  const adults = living(world).filter((a) => {
    const y = ageYears(a, world.day);
    return y >= 18 && y <= 46 && a.health > 48 && a.hunger < 78 && !a.bearing && world.day - a.lastBirth > 220;
  });
  if (glance(world).huts < 1) return;
  for (let i = 0; i < adults.length; i++) {
    for (let j = i + 1; j < adults.length; j++) {
      const a = adults[i]!;
      const b = adults[j]!;
      const bond = ((a.relations[b.id] ?? 0) + (b.relations[a.id] ?? 0)) / 2;
      if (bond < 48) continue;
      if (manhattan(a.x, a.y, b.x, b.y) > 2) continue;
      if (a.food + b.food < 2) continue;
      const chance = 0.012 + (bond - 48) * 0.0004;
      if (!rng.chance(chance)) continue;
      const bearer = rng.chance(0.5) ? a : b;
      const mate = bearer === a ? b : a;
      bearer.bearing = { withId: mate.id, due: world.day + 70 };
      bearer.partnerId = mate.id;
      mate.partnerId = bearer.id;
      bearer.lastText = "身体里有了变化。一个新的生命在靠近。";
      remember(bearer, world.day, `我和${mate.name}将有一个孩子。`, 5, "event");
      remember(mate, world.day, `${bearer.name}告诉我，孩子要来了。`, 5, "event");
      pushNotice(world, `${bearer.name}与${mate.name}等待一个孩子。`);
      if (world.playerPhase === "waiting") {
        world.lifeLog.push({
          day: world.day,
          text: `你感觉到一次降生正在成形。父母会是${bearer.name}与${mate.name}。你还不能选择他们。`,
        });
      }
      return;
    }
  }
}

function deliver(world: World, rng: Rng) {
  for (const bearer of world.agents) {
    if (!bearer.alive || !bearer.bearing) continue;
    if (bearer.health < 18) {
      pushChronicle(world, {
        title: "孩子没能出生",
        detail: `${bearer.name}太虚弱了。那个还没来得及落地的生命停下了。`,
        kind: "life",
        agentIds: [bearer.id, bearer.bearing.withId],
      });
      bearer.bearing = undefined;
      continue;
    }
    if (world.day < bearer.bearing.due) continue;
    const mate = findAgent(world, bearer.bearing.withId);
    const surname = rng.chance(0.5) || !mate ? bearer.surname : mate.surname;
    const given = unusedGiven(world, rng.next);
    const traits = mixTraits(bearer, mate, rng);
    const id = `p${world.nextId++}`;
    const child = makeAgent({
      id,
      surname,
      given,
      sex: rng.chance(0.5) ? "f" : "m",
      traits,
      birthDay: world.day,
      x: bearer.x,
      y: bearer.y,
      hue: (world.nextId * 47) % 360,
      hunger: 18,
      energy: 70,
      health: 86,
      parentIds: mate ? [bearer.id, mate.id] : [bearer.id],
      line: "世界先是温度，然后才是人脸。",
    });
    child.memories[0]!.day = world.day;
    world.agents.push(child);
    bearer.childrenIds.push(child.id);
    bearer.lastBirth = world.day;
    bearer.bearing = undefined;
    bearer.hunger = clamp(bearer.hunger + 8, 0, 100);
    if (mate?.alive) {
      mate.childrenIds.push(child.id);
      mate.lastBirth = world.day;
      bump(bearer, mate, 6);
      bump(mate, bearer, 6);
    }
    const parents = mate?.alive ? `${bearer.name}与${mate.name}` : bearer.name;
    if (world.milestones.birth == null) {
      world.milestones.birth = world.day;
      pushChronicle(world, {
        title: "新的生命",
        detail: `${child.name}出生了。父母是${parents}。这个孩子不是任何人的复制，只是从他们的日子里来。`,
        kind: "life",
        agentIds: [child.id, bearer.id, ...(mate ? [mate.id] : [])],
      });
    } else {
      pushChronicle(world, {
        title: `${child.name}出生`,
        detail: `${parents}的孩子${child.name}来到世界上。`,
        kind: "life",
        agentIds: [child.id, bearer.id, ...(mate ? [mate.id] : [])],
      });
    }
    remember(bearer, world.day, `${child.name}出生了。`, 5, "person");
    if (mate) remember(mate, world.day, `${child.name}出生了。`, 5, "person");
    world.nextBirthDay = world.day + 40;
    if (world.playerPhase === "waiting") incarnate(world, child, true);
  }
}

function mixTraits(a: Agent, b: Agent | undefined, rng: Rng) {
  const keys = ["curiosity", "caution", "warmth", "diligence", "generosity"] as const;
  const traits = { ...a.traits };
  for (const k of keys) {
    const base = b ? (a.traits[k] + b.traits[k]) / 2 : a.traits[k];
    traits[k] = clamp(base + (rng.next() - 0.5) * 0.55, 0.12, 0.94);
  }
  return traits;
}

export function incarnate(world: World, child: Agent, fromWaiting: boolean) {
  for (const a of world.agents) a.isPlayer = false;
  child.isPlayer = true;
  world.playerId = child.id;
  world.playerPhase = "living";
  world.playerIntent = "kin";
  world.playerOverride = null;
  const parents = child.parentIds.map((id) => findAgent(world, id)?.name).filter(Boolean);
  const who = parents.length ? parents.join("与") : "这个世界";
  const text = fromWaiting
    ? `你出生了，成了${child.name}。你没有挑选${who}，是这次降生选中了你。`
    : `你落入已经出生的${child.name}。父母是${who}。上一世的记忆没有跟着你。`;
  world.lifeLog.push({ day: world.day, text });
  pushNotice(world, `有一个意识落入了${child.name}的生命。`);
}

function maybeVignette(world: World, rng: Rng) {
  if (world.playerPhase !== "living" || !world.playerId) return;
  const player = findAgent(world, world.playerId);
  if (!player?.alive) return;
  const y = ageYears(player, world.day);
  if (y >= 7) return;
  const bucket = Math.floor(world.day / 40);
  if (bucket === world.lastVignetteBucket) return;
  world.lastVignetteBucket = bucket;
  const near = living(world)
    .filter((a) => a.id !== player.id && manhattan(a.x, a.y, player.x, player.y) <= 3)
    .slice(0, 2);
  const lines = [
    near[0] ? `你看见${near[0].name}。${near[0].lastText}` : "你听见风穿过草。",
    world.weather === "rain" ? "雨声比人声大。有人把你往干燥的地方挪了挪。" : "",
    world.weather === "frost" ? "冷贴着皮肤。你还不知道这叫冬天。" : "",
    player.hunger > 55 ? "肚子发空。你哭了一会儿，不知道该找谁。" : "你不饿的时候，世界是软的。",
    near[1] ? `${near[1].name}的声音你开始认得。` : "",
  ].filter(Boolean);
  world.lifeLog.push({ day: world.day, text: rng.pick(lines.length ? lines : ["你还很小。"]) });
  if (world.lifeLog.length > 48) world.lifeLog.shift();
}

function grow(world: World, rng: Rng) {
  const season = seasonOf(world.day);
  for (let i = 0; i < world.tiles.length; i++) {
    const t = world.tiles[i]!;
    if (t.biome === "water") continue;
    let g = season === "spring" ? 1.7 : season === "summer" ? 1.25 : season === "autumn" ? 0.45 : -0.15;
    if (world.weather === "rain") g += 0.7;
    if (world.weather === "drought") g -= 1.15;
    if (world.weather === "storm") g += 0.25;
    if (t.biome === "forest") {
      g *= 0.7;
      if (rng.chance(0.35)) t.wood = Math.min(24, t.wood + 0.15);
    }
    if (t.biome === "hill") g *= 0.35;
    if (t.biome === "sand") g *= 0.4;
    t.plants = clamp(t.plants + g * (0.45 + t.fertility), 0, 100);
    if (t.farm > 0) {
      const established = t.farm > 28;
      let fg = (season === "winter" ? 0.15 : 1.45) * (0.45 + t.fertility);
      if (world.weather === "rain") fg *= 1.25;
      if (world.weather === "drought") fg *= 0.45;
      if (!established && (season === "winter" || world.weather === "drought") && rng.chance(0.08)) {
        t.farm = 0;
        const owner = findAgent(world, t.farmOwner);
        if (owner?.alive) {
          owner.lastText = "埋下去的种子没有长出来。";
          remember(owner, world.day, "那颗种子没能发芽。土、水或者季节，总有一样不答应。", 3, "event");
          pushNotice(world, `${owner.name}的种子没有发芽。`);
        }
        continue;
      }
      t.farm = Math.min(100, t.farm + fg);
      if (t.farm >= 100) harvest(world, t, i);
    }
  }
}

function harvest(world: World, tile: Tile, _index: number) {
  const owner = findAgent(world, tile.farmOwner);
  const yieldFood = 3 + Math.round(tile.fertility * 3);
  const seeds = 1 + (tile.fertility > 0.55 ? 1 : 0);
  if (owner?.alive) {
    addFood(owner, tile, yieldFood);
    owner.seeds = Math.min(12, owner.seeds + seeds);
    owner.harvests += 1;
    const knew = owner.knowledge.includes("planting");
    learn(world, owner, "planting", "discover");
    if (!owner.knowledge.includes("edible")) learn(world, owner, "edible", "discover");
    owner.lastText = "地里的东西成熟了，比乱跑摘到的更齐。";
    remember(owner, world.day, "种子埋下去之后，真的长出来了，而且能吃。", 5, "knowledge");
    if (!knew && world.firsts.planting?.agentId === owner.id) {
      pushChronicle(world, {
        title: "第一次收获",
        detail: `${owner.name}等到了自己埋下的种子长成食物。播种从此不再只是猜想。`,
        kind: "discovery",
        agentIds: [owner.id],
      });
    } else {
      pushNotice(world, `${owner.name}收了一块地。`);
    }
  } else {
    tile.plants = clamp(tile.plants + 24, 0, 100);
  }
  tile.farm = 0;
  delete tile.farmOwner;
}

function tickWeather(world: World, rng: Rng) {
  world.weatherLeft -= 1;
  if (world.weatherLeft > 0) return;
  const season = seasonOf(world.day);
  const roll = rng.next();
  if (season === "winter") world.weather = roll < 0.28 ? "frost" : roll < 0.55 ? "clear" : roll < 0.8 ? "storm" : "rain";
  else if (season === "summer") world.weather = roll < 0.18 ? "drought" : roll < 0.55 ? "clear" : roll < 0.85 ? "rain" : "storm";
  else world.weather = roll < 0.4 ? "clear" : roll < 0.75 ? "rain" : roll < 0.92 ? "storm" : "clear";
  world.weatherLeft = 3 + rng.int(5);
  if (world.weather === "storm") {
    pushNotice(world, "风暴经过，没处躲的人几乎做不成事。");
  } else if (world.weather === "frost" || world.weather === "drought") {
    const title = world.weather === "frost" ? "霜" : "旱";
    const recent = world.chronicle.slice(-8).some((c) => c.title === title && world.day - c.day < 100);
    if (!recent) {
      pushChronicle(world, {
        title,
        detail:
          world.weather === "frost"
            ? "霜盖住了地面。没有屋子的人会在夜里失去体温。"
            : "好几天没有像样的雨。新埋下的种子最容易死。",
        kind: "crisis",
        agentIds: [],
      });
    }
  }
}

function maybeNameSettlement(world: World, agent: Agent) {
  if (world.settlement) return;
  const huts: { x: number; y: number }[] = [];
  world.tiles.forEach((t, i) => {
    if (t.structure === "hut") huts.push({ x: i % world.width, y: Math.floor(i / world.width) });
  });
  if (huts.length < 2) return;
  let clustered = false;
  for (let i = 0; i < huts.length && !clustered; i++) {
    for (let j = i + 1; j < huts.length; j++) {
      if (manhattan(huts[i]!.x, huts[i]!.y, huts[j]!.x, huts[j]!.y) <= 6) clustered = true;
    }
  }
  if (!clustered) return;
  const name = SETTLEMENTS[world.seed % SETTLEMENTS.length]!;
  const hx = huts[0]!.x;
  const hy = huts[0]!.y;
  world.settlement = { name, x: hx, y: hy };
  world.milestones.settlement = world.day;
  pushChronicle(world, {
    title: `人们叫它「${name}」`,
    detail: `两处能挡风的地方靠得够近，${agent.name}和其他人开始用一个名字称呼这里。它还不是城，只是有人打算留下。`,
    kind: "settlement",
    agentIds: [agent.id],
  });
}

function searchNear(world: World, agent: Agent, radius: number, score: (t: Tile, dist: number) => number) {
  const qx = [agent.x];
  const qy = [agent.y];
  const qd = [0];
  const seen = new Set<string>([`${agent.x},${agent.y}`]);
  let best: { x: number; y: number } | null = null;
  let bestS = 0;
  for (let i = 0; i < qx.length; i++) {
    const x = qx[i]!;
    const y = qy[i]!;
    const d = qd[i]!;
    const s = score(world.tiles[tileIndex(world, x, y)]!, d);
    if (s > bestS) {
      bestS = s;
      best = { x, y };
    }
    if (d >= radius) continue;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      const key = `${nx},${ny}`;
      if (seen.has(key) || !passable(world, nx, ny)) continue;
      seen.add(key);
      qx.push(nx);
      qy.push(ny);
      qd.push(d + 1);
    }
  }
  return best;
}

function exploreTarget(world: World, agent: Agent, rng: Rng) {
  return searchNear(world, agent, 8, (t, d) => 6 - Math.min(6, t.traffic) + d * 0.2 + rng.next() * 0.4);
}

function stepToward(world: World, agent: Agent, tx: number, ty: number, rng: Rng) {
  if (agent.x === tx && agent.y === ty) return false;
  const start = `${agent.x},${agent.y}`;
  const goal = `${tx},${ty}`;
  const prev = new Map<string, string>();
  const q = [start];
  prev.set(start, "");
  let found = "";
  for (let i = 0; i < q.length && !found; i++) {
    const cur = q[i]!;
    const [x, y] = cur.split(",").map(Number);
    for (const [dx, dy] of DIRS) {
      const nx = x! + dx;
      const ny = y! + dy;
      if (!passable(world, nx, ny)) continue;
      const key = `${nx},${ny}`;
      if (prev.has(key)) continue;
      prev.set(key, cur);
      q.push(key);
      if (key === goal) {
        found = key;
        break;
      }
    }
  }
  if (!found) {
    const options = DIRS.map(([dx, dy]) => ({ x: agent.x + dx, y: agent.y + dy })).filter((p) => passable(world, p.x, p.y));
    if (!options.length) return false;
    const pick = options[rng.int(options.length)]!;
    agent.x = pick.x;
    agent.y = pick.y;
  } else {
    let cur = found;
    let parent = prev.get(cur) ?? "";
    while (parent && parent !== start) {
      cur = parent;
      parent = prev.get(cur) ?? "";
    }
    const [nx, ny] = cur.split(",").map(Number);
    agent.x = nx!;
    agent.y = ny!;
  }
  world.tiles[tileIndex(world, agent.x, agent.y)]!.traffic += 1;
  agent.steps += 1;
  const biome = world.tiles[tileIndex(world, agent.x, agent.y)]!.biome;
  if (!agent.seenBiomes.includes(biome)) agent.seenBiomes.push(biome);
  return true;
}

function addFood(agent: Agent, tile: Tile, amount: number) {
  const room = Math.max(0, CARRY_FOOD - agent.food);
  const keep = Math.min(room, amount);
  agent.food += keep;
  const left = amount - keep;
  if (left > 0 && tile.structure === "store") tile.stored = Math.min(48, tile.stored + left);
}

function mustFeed(world: World, agent: Agent) {
  const child = [...agent.childrenIds]
    .map((id) => findAgent(world, id))
    .filter((c): c is Agent => !!c && c.alive && ageYears(c, world.day) < 8)
    .sort((a, b) => b.hunger - a.hunger)[0];
  if (!child || child.hunger < 46) return false;
  const young = ageYears(child, world.day) < 5;
  if (agent.food <= 0 && !young) return false;
  return child.hunger > 58 || agent.traits.warmth + agent.traits.generosity > 0.75;
}

function countStructures(world: World, kind: "hut" | "store") {
  let n = 0;
  for (const t of world.tiles) if (t.structure === kind) n++;
  return n;
}

function isSheltered(world: World, agent: Agent) {
  for (let y = agent.y - 1; y <= agent.y + 1; y++) {
    for (let x = agent.x - 1; x <= agent.x + 1; x++) {
      if (!inBounds(world, x, y)) continue;
      if (world.tiles[tileIndex(world, x, y)]!.structure === "hut") return true;
    }
  }
  return false;
}

function nearestStructure(world: World, agent: Agent, kind: "hut" | "store", radius: number) {
  let best: { x: number; y: number; d: number } | null = null;
  for (let y = agent.y - radius; y <= agent.y + radius; y++) {
    for (let x = agent.x - radius; x <= agent.x + radius; x++) {
      if (!inBounds(world, x, y)) continue;
      const t = world.tiles[tileIndex(world, x, y)]!;
      if (t.structure !== kind) continue;
      const d = manhattan(agent.x, agent.y, x, y);
      if (!best || d < best.d) best = { x, y, d };
    }
  }
  return best;
}

function storeWithFood(world: World, agent: Agent) {
  let best: { x: number; y: number; d: number } | null = null;
  for (let y = 0; y < world.height; y++) {
    for (let x = 0; x < world.width; x++) {
      const t = world.tiles[tileIndex(world, x, y)]!;
      if (t.stored <= 0) continue;
      const d = manhattan(agent.x, agent.y, x, y);
      if (d > 8) continue;
      if (!best || d < best.d) best = { x, y, d };
    }
  }
  return best;
}

function plantable(t: Tile) {
  return t.structure === "none" && t.farm === 0 && t.fertility >= 0.38 && (t.biome === "grass" || t.biome === "wet" || t.biome === "forest");
}

function buildable(t: Tile) {
  return t.structure === "none" && t.biome !== "water" && t.biome !== "hill";
}

function canPlantTileNear(world: World, agent: Agent) {
  const here = world.tiles[tileIndex(world, agent.x, agent.y)]!;
  if (plantable(here) || here.farm === 0) {
    if (here.fertility >= 0.38 && here.biome !== "water" && here.biome !== "hill" && here.structure === "none" && here.farm === 0)
      return true;
  }
  return !!searchNear(world, agent, 6, (t) => (plantable(t) ? t.fertility : 0));
}

function ownOrClaimFarm(world: World, agent: Agent) {
  let best: { x: number; y: number; d: number } | null = null;
  for (let y = agent.y - 8; y <= agent.y + 8; y++) {
    for (let x = agent.x - 8; x <= agent.x + 8; x++) {
      if (!inBounds(world, x, y)) continue;
      const t = world.tiles[tileIndex(world, x, y)]!;
      if (t.farm <= 0) continue;
      const owner = findAgent(world, t.farmOwner);
      const mine = t.farmOwner === agent.id || !owner?.alive;
      if (!mine) continue;
      const d = manhattan(agent.x, agent.y, x, y);
      if (!best || d < best.d) best = { x, y, d };
    }
  }
  return best;
}

function hungryChild(world: World, agent: Agent) {
  let best: Agent | null = null;
  for (const id of agent.childrenIds) {
    const c = findAgent(world, id);
    if (!c?.alive) continue;
    if (ageYears(c, world.day) > 6) continue;
    if (c.hunger < 30 && manhattan(agent.x, agent.y, c.x, c.y) > 4) continue;
    if (!best || c.hunger > best.hunger) best = c;
  }
  return best;
}

function nearestOwnChild(world: World, agent: Agent) {
  let best: Agent | null = null;
  let d = Infinity;
  for (const id of agent.childrenIds) {
    const c = findAgent(world, id);
    if (!c?.alive || ageYears(c, world.day) > 6) continue;
    const dist = manhattan(agent.x, agent.y, c.x, c.y);
    if (dist < d) {
      d = dist;
      best = c;
    }
  }
  return best;
}

function remember(agent: Agent, day: number, text: string, importance: number, kind: "event" | "person" | "knowledge") {
  if (agent.memories.some((m) => m.text === text)) return;
  agent.memories.push({ day, text, importance, kind });
  if (agent.memories.length > 16) {
    let idx = 0;
    for (let i = 1; i < agent.memories.length; i++) {
      const m = agent.memories[i]!;
      const b = agent.memories[idx]!;
      if (m.importance < b.importance || (m.importance === b.importance && m.day < b.day)) idx = i;
    }
    agent.memories.splice(idx, 1);
  }
}

function bump(a: Agent, b: Agent, n: number) {
  a.relations[b.id] = clamp((a.relations[b.id] ?? 0) + n, -40, 100);
}

function biomeName(b: Biome) {
  switch (b) {
    case "grass":
      return "开阔的草地";
    case "forest":
      return "林地";
    case "water":
      return "河";
    case "hill":
      return "坡地";
    case "wet":
      return "水边的湿地";
    case "sand":
      return "干而硬的地";
  }
}

export function topBonds(world: World, agent?: Agent) {
  const rows: { a: Agent; b: Agent; n: number }[] = [];
  const people = agent ? [agent] : living(world);
  for (const a of people) {
    for (const [id, n] of Object.entries(a.relations)) {
      if (n < 8) continue;
      const b = findAgent(world, id);
      if (!b) continue;
      if (!agent && a.id > b.id) continue;
      rows.push({ a, b, n });
    }
  }
  rows.sort((p, q) => q.n - p.n);
  return rows.slice(0, 12);
}

