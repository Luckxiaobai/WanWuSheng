import {
  addTrust,
  bestShelterAt,
  chebyshev,
  chronicle,
  findTile,
  getTile,
  getTrust,
  learn,
  living,
  nearestPerson,
  personById,
  remember,
  rnd,
  seasonIndex,
  stepToward,
} from "./helpers.ts";
import type { Person, Task, TaskType, Tile, World } from "./types.ts";

const FOOD_CAP = 6;
const CACHE_CAP = 18;

const GOAL: Record<TaskType, string> = {
  forage: "找吃的",
  explore: "往远处看看",
  rest: "歇一歇",
  gather_wood: "收集木头",
  gather_stone: "收集石块",
  build: "做一处遮蔽",
  plant: "试试把种子埋进土里",
  talk: "去找人说话",
  follow: "跟着亲近的人",
  drink: "到水边",
  harvest: "收回长成的植株",
  care: "照看家里的人",
};

function setTask(p: Person, task: Task) {
  p.task = task;
  p.goal = GOAL[task.type];
}

export function clearTask(p: Person, goal = "看看接下来做什么") {
  p.task = null;
  p.goal = goal;
}

function intentBonus(p: Person, type: TaskType) {
  const i = p.intent;
  if (!i) return 0;
  if (i === "explore" && type === "explore") return 28;
  if (i === "forage" && (type === "forage" || type === "harvest")) return 24;
  if (i === "farm" && (type === "plant" || type === "harvest")) return 36;
  if (i === "build" && (type === "build" || type === "gather_wood")) return 32;
  if (i === "bond" && type === "talk") return 30;
  if (i === "quiet" && type === "rest") return 18;
  if (i === "follow" && type === "follow") return 34;
  if (i === "quiet" && type === "explore") return -12;
  return 0;
}

export function pickTask(world: World, p: Person): Task {
  const season = seasonIndex(world.day);
  const winterPrep = season === 2;
  const cold = season === 3 || winterPrep;
  const shelter = bestShelterAt(world, p.x, p.y, 4);
  const scores: Record<TaskType, number> = {
    forage: 0,
    explore: 0,
    rest: 0,
    gather_wood: 0,
    gather_stone: 0,
    build: 0,
    plant: 0,
    talk: 0,
    follow: 0,
    drink: 0,
    harvest: 0,
    care: 0,
  };

  if (p.hunger > 85) scores.forage += 80;
  else if (p.hunger > 55) scores.forage += 28 + (p.hunger - 55) * 0.6;
  else if (p.hunger > 35) scores.forage += 10;
  if (p.food > 0 && p.hunger > 45) scores.forage += 20;

  const hereNow = getTile(world, p.x, p.y);
  const localPlants = hereNow?.plants ?? 0;
  const mature = findTile(world, p.x, p.y, 8, (t, _x, _y, d) =>
    t.farm >= 100 ? 70 - d * 2 : -1,
  );
  if (mature.score > 0 && localPlants < 28) scores.harvest += 34 + (p.hunger > 55 ? 18 : 0);
  else if (mature.score > 0) scores.harvest += 8;

  if (localPlants > 18 && p.hunger > 42) scores.forage += 22;

  if (p.energy < 28) scores.rest += 70;
  else if (p.energy < 48) scores.rest += 16;

  if (p.warmth < 30) {
    scores.rest += 40;
    scores.build += 30;
    scores.explore -= 20;
  }
  if (cold && shelter.level === 0) {
    scores.gather_wood += 12 + p.caution * 0.28;
    scores.build += p.wood >= 2 ? 36 + p.craft * 0.15 : 0;
  } else if (cold && shelter.level === 1 && p.know.camp) {
    scores.build += p.wood >= 3 ? 22 : 8;
    scores.gather_wood += p.wood < 3 ? 18 : 0;
  }
  if (p.wood < 2 && (cold || p.craft > 60)) scores.gather_wood += 8 + p.craft * 0.12;
  if (!cold && p.craft > 70 && shelter.level === 0 && p.wood >= 2) scores.build += 14;

  scores.explore += p.curiosity * 0.34 + (p.hunger < 50 ? 6 : 0);
  if (p.hunger > 70) scores.explore -= 15;

  scores.talk += p.sociability * 0.32;
  if (p.hunger < 60 && p.energy > 35) scores.talk += 6;

  if (season === 1 && p.warmth > 50) scores.drink += 6 + (100 - p.health) * 0.05;

  if (season === 2) {
    if (p.food < 5) {
      scores.forage += 36;
      scores.harvest += 28;
      scores.explore -= 14;
    } else {
      scores.rest += 20;
      scores.gather_wood += 12;
    }
  }
  if (season === 3) {
    scores.explore -= 26;
    if (shelter.level > 0 && p.warmth < 78) scores.rest += 28;
    if (p.food < 2) scores.forage += 18;
  }
  if (p.warmth < 55 && season >= 2) {
    scores.explore -= 28;
    scores.gather_wood += 18;
    scores.build += 16;
    scores.rest += 12;
  }

  let nearbyFarms = 0;
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      const t = getTile(world, p.x + dx, p.y + dy);
      if (t && t.farm > 0) nearbyFarms++;
    }
  }
  if (
    p.seeds > 0 &&
    (season === 0 || season === 1) &&
    (p.know.plant || p.curiosity > 62) &&
    nearbyFarms < 4
  ) {
    scores.plant += (p.know.plant ? 26 : 14) + p.curiosity * 0.08;
  }

  if (!p.know.plant && p.seeds > 0 && (season === 0 || season === 1) && p.curiosity > 55 && p.hunger < 62) {
    scores.plant += 16 + p.curiosity * 0.16;
  }

  const kid = nearestPerson(
    world,
    p,
    (o) =>
      o.age < 12 &&
      (o.motherId === p.id || o.fatherId === p.id) &&
      o.hunger > 58,
    14,
  );
  if (kid && p.kindness > 20) scores.care += 20 + kid.hunger * 0.25;

  const parent = nearestPerson(
    world,
    p,
    (o) => o.id === p.motherId || o.id === p.fatherId,
    16,
  );
  if (p.age < 18 && parent) scores.follow += 22 + (p.age < 12 ? 20 : 0);

  (Object.keys(scores) as TaskType[]).forEach((k) => {
    scores[k] += intentBonus(p, k) + rnd(world) * 6;
  });

  if (p.hunger > 88) {
    scores.forage += 50;
    scores.explore = Math.min(scores.explore, 10);
  }
  if (p.energy < 16) scores.rest += 50;

  let best: TaskType = "forage";
  let bv = -Infinity;
  for (const k of Object.keys(scores) as TaskType[]) {
    if (scores[k] > bv) {
      bv = scores[k];
      best = k;
    }
  }
  return taskFor(world, p, best);
}

function taskFor(world: World, p: Person, type: TaskType): Task {
  const days = {
    forage: 3,
    explore: 5,
    rest: 2,
    gather_wood: 3,
    gather_stone: 3,
    build: 4,
    plant: 3,
    talk: 2,
    follow: 3,
    drink: 1,
    harvest: 2,
    care: 3,
  }[type];

  if (type === "forage" || type === "harvest") {
    const season = seasonIndex(world.day);
    const radius = season >= 2 ? 16 : 12;
    const cacheW = season === 3 ? 16 : 5;
    const spot = findTile(world, p.x, p.y, radius, (t, _x, _y, d) => {
      const food = t.plants + (t.farm >= 100 ? 80 : 0) + t.cache * cacheW;
      return food - d * 1.6;
    });
    return { type: spot.score > 8 ? (getTile(world, spot.x, spot.y)!.farm >= 100 ? "harvest" : "forage") : "explore", x: spot.x, y: spot.y, days };
  }
  if (type === "explore") {
    const spot = findTile(world, p.x, p.y, 16, (t, _x, _y, d) => {
      const bias = p.hunger > 45 ? t.plants : t.terrain === "forest" ? 20 : 8;
      return bias + d * 0.8 + rnd(world) * 10;
    });
    return { type, x: spot.x, y: spot.y, days };
  }
  if (type === "gather_wood") {
    const spot = findTile(world, p.x, p.y, 14, (t, _x, _y, d) => t.wood - d * 1.2);
    return { type, x: spot.x, y: spot.y, days };
  }
  if (type === "gather_stone") {
    const spot = findTile(world, p.x, p.y, 14, (t, _x, _y, d) => t.stone * 2 - d);
    return { type, x: spot.x, y: spot.y, days };
  }
  if (type === "build") {
    const level: 1 | 2 = p.know.camp && p.wood >= 3 ? 2 : 1;
    const home =
      p.homeX !== undefined && p.homeY !== undefined
        ? { x: p.homeX, y: p.homeY }
        : findTile(world, p.x, p.y, 6, (t, _x, _y, d) => {
            if (t.shelter > 0) return -20;
            return (t.terrain === "meadow" || t.terrain === "bank" ? 14 : 0) + t.moisture * 18 - d;
          });
    return { type, x: home.x, y: home.y, days, shelterLevel: level };
  }
  if (type === "plant") {
    const spot = findTile(world, p.x, p.y, 8, (t, _x, _y, d) => {
      if (t.farm > 0 || t.terrain === "hill") return -30;
      return t.fertility * 40 + t.moisture * 30 - d;
    });
    return { type, x: spot.x, y: spot.y, days };
  }
  if (type === "talk" || type === "follow" || type === "care") {
    const other =
      type === "care"
        ? nearestPerson(
            world,
            p,
            (o) => o.age < 12 && (o.motherId === p.id || o.fatherId === p.id),
            18,
          )
        : type === "follow"
          ? nearestPerson(world, p, (o) => o.id === p.motherId || o.id === p.fatherId || o.id === p.partnerId, 20) ??
            nearestPerson(world, p, (o) => o.age >= 16, 12)
          : nearestPerson(world, p, (o) => o.age >= 14, 14);
    if (!other) return taskFor(world, p, p.hunger > 40 ? "forage" : "explore");
    return { type, x: other.x, y: other.y, days, targetId: other.id };
  }
  if (type === "drink") {
    const spot = findTile(world, p.x, p.y, 12, (_t, x, y, d) => {
      const w = getTile(world, x, y);
      if (!w) return -1;
      let water = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const n = getTile(world, x + dx, y + dy);
          if (n?.terrain === "water") water = 20;
        }
      }
      return water - d;
    });
    return { type, x: spot.x, y: spot.y, days };
  }
  const sh = bestShelterAt(world, p.x, p.y, 8);
  const tx = p.homeX ?? (sh.level > 0 ? sh.x : p.x);
  const ty = p.homeY ?? (sh.level > 0 ? sh.y : p.y);
  return { type: "rest", x: tx, y: ty, days };
}

function eatCarried(world: World, p: Person) {
  if (p.food <= 0 || p.hunger < 42) return false;
  p.food--;
  p.hunger = Math.max(0, p.hunger - 34);
  return true;
}

function tryQuarrel(world: World, p: Person) {
  if (p.hunger < 88 || p.kindness > 48) return;
  for (const o of world.people) {
    if (!o.alive || o.id === p.id || o.food <= 0) continue;
    if (chebyshev(p.x, p.y, o.x, o.y) > 1) continue;
    const trust = getTrust(world, p.id, o.id);
    if (trust > 20) continue;
    if (p.caution < 55 && rnd(world) < 0.45) {
      o.food--;
      p.food++;
      addTrust(world, p.id, o.id, -28);
      remember(world, p, `我拿了${o.name}的食物。`, "person", o.id);
      remember(world, o, `${p.name}拿走了我的食物。`, "person", p.id);
      if (!world.firstQuarrel) {
        world.firstQuarrel = true;
        chronicle(world, "quarrel", `${p.name}和${o.name}为食物起了争执。`, true);
      }
      return;
    }
    if (o.kindness > 55) {
      o.food--;
      p.hunger = Math.max(0, p.hunger - 30);
      addTrust(world, p.id, o.id, 8);
      remember(world, p, `${o.name}把食物分给了我。`, "person", o.id);
      remember(world, o, `我把食物给了${p.name}。`, "person", p.id);
      return;
    }
  }
}

function converse(world: World, a: Person, b: Person) {
  addTrust(world, a.id, b.id, 4 + a.sociability / 50);
  const keys = ["forage", "plant", "camp", "hut", "stone"] as const;
  for (const key of keys) {
    if (a.know[key] && !b.know[key] && rnd(world) < 0.42 + a.kindness / 400) {
      learn(world, b, key, `${a.name}告诉了${b.name}。`);
      remember(world, a, `我把「${key === "plant" ? "种植" : "这件事"}」告诉了${b.name}。`, "person", b.id);
      break;
    }
    if (b.know[key] && !a.know[key] && rnd(world) < 0.28) {
      learn(world, a, key, `${b.name}告诉了${a.name}。`);
      break;
    }
  }
  const trust = getTrust(world, a.id, b.id);
  if (
    trust > 62 &&
    !a.partnerId &&
    !b.partnerId &&
    a.age >= 18 &&
    b.age >= 18 &&
    a.age < 48 &&
    b.age < 52
  ) {
    a.partnerId = b.id;
    b.partnerId = a.id;
    remember(world, a, `我和${b.name}决定一起生活。`, "person", b.id);
    remember(world, b, `我和${a.name}决定一起生活。`, "person", a.id);
    chronicle(world, "bond", `${a.name}与${b.name}开始一起生活。`, true);
  }
  a.hunger = Math.min(100, a.hunger + 1);
}

export function perform(world: World, p: Person, task: Task) {
  p.goal = GOAL[task.type];
  if (task.targetId) {
    const target = personById(world, task.targetId);
    if (target?.alive) {
      task.x = target.x;
      task.y = target.y;
    }
  }
  const tile = () => getTile(world, p.x, p.y)!;

  if (task.type === "forage") {
    tryQuarrel(world, p);
    if (eatCarried(world, p)) {
      p.energy = Math.max(0, p.energy - 2);
      return;
    }
    const here = tile();
    if (here.cache > 0 && p.hunger > 48) {
      here.cache--;
      p.hunger = Math.max(0, p.hunger - 30);
      return;
    }
    if (here.farm >= 100) {
      harvest(world, p, here);
      return;
    }
    if (here.plants > 12 && (p.know.forage || p.hunger > 78 || p.curiosity > 68)) {
      const experiment = !p.know.forage;
      if (experiment && rnd(world) < 0.28) {
        here.plants = Math.max(0, here.plants - 8);
        p.hunger = Math.min(100, p.hunger + 4);
        p.health = Math.max(0, p.health - 14);
        remember(world, p, "我吃了一种不认识的植物，肚子很不舒服。");
        return;
      }
      here.plants = Math.max(0, here.plants - 12);
      p.hunger = Math.max(0, p.hunger - (p.know.stone ? 30 : 24));
      if (experiment) learn(world, p, "forage", "试过以后，肚子没有痛。");
      if (here.plants > 20 && p.seeds < 4 && rnd(world) < 0.22) {
        p.seeds++;
        if (p.seeds === 1) remember(world, p, "我留下了一些种子，还不确定能做什么。", "knowledge");
      }
      p.energy = Math.max(0, p.energy - 8);
      return;
    }
    if (here.plants > 18 && p.food < FOOD_CAP && p.hunger < 52 && (p.know.forage || p.know.plant)) {
      here.plants = Math.max(0, here.plants - 10);
      p.food++;
      p.energy = Math.max(0, p.energy - 6);
      return;
    }
    p.energy = Math.max(0, p.energy - 6);
    const arrived = stepToward(world, p, task.x, task.y);
    if (!arrived && chebyshev(p.x, p.y, task.x, task.y) <= 1) task.days = 1;
    return;
  }

  if (task.type === "harvest") {
    const here = tile();
    if (here.farm >= 100) {
      harvest(world, p, here);
      return;
    }
    stepToward(world, p, task.x, task.y);
    p.energy = Math.max(0, p.energy - 6);
    return;
  }

  if (task.type === "gather_wood" || task.type === "gather_stone") {
    const here = tile();
    if (task.type === "gather_wood" && here.wood > 6 && p.wood < 4) {
      here.wood = Math.max(0, here.wood - 8);
      p.wood++;
      p.energy = Math.max(0, p.energy - 10);
      if (here.wood < 12) remember(world, p, "这附近的木头变少了。");
      return;
    }
    if (task.type === "gather_stone" && here.stone > 2 && p.stone < 3) {
      here.stone = Math.max(0, here.stone - 4);
      p.stone++;
      p.energy = Math.max(0, p.energy - 10);
      if (!p.know.stone && p.craft + p.curiosity > 96 && rnd(world) < 0.35) {
        learn(world, p, "stone", "薄石片比手更适合剖开植物。");
      }
      return;
    }
    stepToward(world, p, task.x, task.y);
    p.energy = Math.max(0, p.energy - 6);
    return;
  }

  if (task.type === "build") {
    if (p.x !== task.x || p.y !== task.y) {
      stepToward(world, p, task.x, task.y);
      p.energy = Math.max(0, p.energy - 7);
      return;
    }
    const here = tile();
    const want = task.shelterLevel ?? 1;
    if (want >= 2 && p.know.camp && p.wood >= 3 && here.shelter < 2) {
      p.wood -= 3;
      if (p.know.stone && p.stone > 0) p.stone--;
      here.shelter = 2;
      p.homeX = p.x;
      p.homeY = p.y;
      learn(world, p, "hut", "屋子立住了，风被挡住。");
      if (!p.know.camp) learn(world, p, "camp", "先有棚，才有屋子。");
      remember(world, p, "我把家放在了这里。");
      return;
    }
    if (here.shelter === 0 && p.wood >= 2) {
      if (!p.know.camp && rnd(world) < 0.22) {
        p.wood--;
        remember(world, p, "棚倒了。柴不够，或者方法不对。");
        p.energy = Math.max(0, p.energy - 8);
        return;
      }
      p.wood -= 2;
      here.shelter = 1;
      p.homeX = p.x;
      p.homeY = p.y;
      learn(world, p, "camp", "棚立住了，夜里的风小了一点。");
      return;
    }
    if (p.wood < 2) {
      p.task = taskFor(world, p, "gather_wood");
    }
    return;
  }

  if (task.type === "plant") {
    if (p.seeds <= 0) return;
    if (p.x !== task.x || p.y !== task.y) {
      stepToward(world, p, task.x, task.y);
      return;
    }
    const here = tile();
    if (here.farm > 0) return;
    if (here.moisture < 0.28 || here.fertility < 0.32 || here.terrain === "hill") {
      if (rnd(world) < 0.5) p.seeds--;
      remember(world, p, "种子埋下去没有动静。也许这里太干，或者不该是这里。");
      return;
    }
    p.seeds--;
    here.farm = 6;
    here.farmerId = p.id;
    remember(world, p, "我把种子埋进土里，还不知道会不会长出来。", "knowledge");
    p.energy = Math.max(0, p.energy - 8);
    return;
  }

  if (task.type === "talk" || task.type === "care" || task.type === "follow") {
    const other = personById(world, task.targetId);
    if (!other?.alive) return;
    if (chebyshev(p.x, p.y, other.x, other.y) > 1) {
      stepToward(world, p, other.x, other.y);
      p.energy = Math.max(0, p.energy - 5);
      return;
    }
    if (task.type === "talk") converse(world, p, other);
    else if (task.type === "care") {
      if (p.food > 0 && other.hunger > 40) {
        p.food--;
        other.hunger = Math.max(0, other.hunger - 32);
        remember(world, p, `我把吃的留给了${other.name}。`, "person", other.id);
        remember(world, other, `${p.name}给了我吃的。`, "person", p.id);
        addTrust(world, p.id, other.id, 6);
      } else {
        converse(world, p, other);
      }
    } else if (p.age >= 6 && rnd(world) < 0.18) {
      const keys = ["forage", "plant", "camp", "hut", "stone"] as const;
      for (const key of keys) {
        if (other.know[key] && !p.know[key]) {
          if (rnd(world) < 0.5) learn(world, p, key, `看着${other.name}做的。`);
          break;
        }
      }
    }
    return;
  }

  if (task.type === "drink") {
    let byWater = false;
    for (let dy = -1; dy <= 1 && !byWater; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const n = getTile(world, p.x + dx, p.y + dy);
        if (n?.terrain === "water") byWater = true;
      }
    }
    if (!byWater) {
      stepToward(world, p, task.x, task.y);
      return;
    }
    p.health = Math.min(100, p.health + 2);
    p.warmth = Math.min(100, p.warmth + 1);
    return;
  }

  if (p.x !== task.x || p.y !== task.y) {
    stepToward(world, p, task.x, task.y);
    return;
  }
  p.energy = Math.min(100, p.energy + 36);
  const sh = tile().shelter;
  if (sh >= 2) p.warmth = Math.min(100, p.warmth + 16);
  else if (sh === 1) p.warmth = Math.min(100, p.warmth + 9);
  if (sh > 0 && p.food > 2 && tile().cache < CACHE_CAP) {
    p.food--;
    tile().cache++;
  }
}

function harvest(world: World, p: Person, here: Tile) {
  here.farm = 0;
  if (p.hunger > 36) p.hunger = Math.max(0, p.hunger - 34);
  p.food = Math.min(FOOD_CAP, p.food + (p.hunger > 58 ? 1 : 2));
  p.seeds = Math.min(5, p.seeds + 1);
  if (!p.know.plant) learn(world, p, "plant", "长成的植株能吃，也能再留下种子。");
  const season = seasonIndex(world.day);
  if (p.know.plant && season !== 3) {
    here.farm = 14;
    here.farmerId = p.id;
  } else {
    here.farmerId = undefined;
  }
  p.energy = Math.max(0, p.energy - 7);
  remember(world, p, "我收回了一块地上长出来的东西。", "knowledge");
}

export function act(world: World, p: Person) {
  if (p.age < 6) {
    childFollow(world, p);
    return;
  }
  if (satisfyHunger(world, p)) {
    p.goal = "吃东西";
    if (p.task) {
      p.task.days -= 1;
      if (p.task.days <= 0) p.task = null;
    }
    return;
  }
  const critical = p.hunger > 86 || p.energy < 14 || p.warmth < 22;
  if (critical) p.task = null;
  if (!p.task || p.task.days <= 0) {
    const task = pickTask(world, p);
    setTask(p, task);
  }
  if (!p.task) return;
  perform(world, p, p.task);
  p.task.days -= 1;
  if (p.task.days <= 0) p.task = null;
}

function satisfyHunger(world: World, p: Person) {
  if (p.food > 0 && p.hunger > 46) {
    p.food--;
    p.hunger = Math.max(0, p.hunger - 36);
  }
  const here = getTile(world, p.x, p.y);
  if (!here || p.hunger < 66) return false;
  if (here.cache > 0) {
    here.cache--;
    p.hunger = Math.max(0, p.hunger - 32);
    if (p.hunger < 66) return false;
  }
  if (here.farm >= 100) {
    harvest(world, p, here);
    return true;
  }
  if (here.plants > 14 && (p.know.forage || p.hunger > 82 || p.curiosity > 72)) {
    const experiment = !p.know.forage;
    if (experiment && rnd(world) < 0.28) {
      here.plants = Math.max(0, here.plants - 8);
      p.health = Math.max(0, p.health - 14);
      p.hunger = Math.min(100, p.hunger + 2);
      remember(world, p, "我吃了一种不认识的植物，肚子很不舒服。");
      return true;
    }
    here.plants = Math.max(0, here.plants - 12);
    p.hunger = Math.max(0, p.hunger - (p.know.stone ? 30 : 26));
    if (experiment) learn(world, p, "forage", "试过以后，肚子没有痛。");
    if (here.plants > 22 && p.seeds < 3 && rnd(world) < 0.16) p.seeds++;
    p.energy = Math.max(0, p.energy - 6);
    return true;
  }
  return false;
}

function childFollow(world: World, p: Person) {
  p.goal = "跟着家人";
  const parent =
    personById(world, p.motherId) ??
    personById(world, p.fatherId) ??
    nearestPerson(world, p, (o) => o.age >= 16, 20);
  if (!parent?.alive) return;
  if (chebyshev(p.x, p.y, parent.x, parent.y) > 0) stepToward(world, p, parent.x, parent.y);
  if (p.energy < 70) p.energy = Math.min(100, p.energy + 10);
}

export function adultCount(world: World) {
  return living(world).filter((p) => p.age >= 16).length;
}
