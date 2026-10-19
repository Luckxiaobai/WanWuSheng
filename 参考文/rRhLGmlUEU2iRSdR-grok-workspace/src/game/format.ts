import type { Agent, KnowledgeId, Season, Weather, World } from "./types";

export const YEAR = 360;

export const KNOWLEDGE: Record<KnowledgeId, { name: string; blurb: string }> = {
  edible: { name: "可食之物", blurb: "某些野生的果实和嫩叶可以吃。" },
  planting: { name: "播种", blurb: "种子埋进合适的土里，会自己长出来。" },
  shelter: { name: "遮蔽", blurb: "用树枝和厚叶搭起能挡风的地方。" },
  storage: { name: "储藏", blurb: "把多余的食物收在一处，留给坏天气。" },
  stone_tools: { name: "石器", blurb: "石片绑在木柄上，采集变得更快。" },
};

export const KNOWLEDGE_ORDER: KnowledgeId[] = ["edible", "planting", "shelter", "storage", "stone_tools"];

const SEASONS: { id: Season; name: string }[] = [
  { id: "spring", name: "春" },
  { id: "summer", name: "夏" },
  { id: "autumn", name: "秋" },
  { id: "winter", name: "冬" },
];

export function dateParts(day: number) {
  const year = Math.floor(day / YEAR) + 1;
  const doy = ((day % YEAR) + YEAR) % YEAR;
  const seasonIndex = Math.min(3, Math.floor(doy / 90));
  const season = SEASONS[seasonIndex]!;
  return {
    year,
    doy,
    season: season.id,
    seasonName: season.name,
    seasonDay: (doy % 90) + 1,
    label: `第 ${year} 年 · ${season.name} · 第 ${(doy % 90) + 1} 日`,
  };
}

export function seasonOf(day: number): Season {
  return dateParts(day).season;
}

export function ageDays(agent: Agent, day: number) {
  return day - agent.birthDay;
}

export function ageYears(agent: Agent, day: number) {
  return ageDays(agent, day) / YEAR;
}

export function ageLabel(agent: Agent, day: number) {
  const days = Math.max(0, ageDays(agent, day));
  if (days < 30) return "未满月";
  if (days < YEAR) return `${Math.max(1, Math.round(days / 30))} 个月`;
  return `${Math.floor(days / YEAR)} 岁`;
}

export function weatherName(w: Weather) {
  switch (w) {
    case "clear":
      return "晴";
    case "rain":
      return "雨";
    case "storm":
      return "风暴";
    case "frost":
      return "霜";
    case "drought":
      return "旱";
  }
}

export function seasonBlurb(season: Season, weather: Weather) {
  const sky = weatherName(weather);
  switch (season) {
    case "spring":
      return `${sky}。土是湿的，植物长得很快。`;
    case "summer":
      return `${sky}。白天很长，水和荫凉变得金贵。`;
    case "autumn":
      return `${sky}。该把吃的和树枝收起来了。`;
    case "winter":
      return `${sky}。没有遮蔽的人会一直掉体温。`;
  }
}

export const TRAIT_LABELS: { key: keyof Agent["traits"]; label: string }[] = [
  { key: "curiosity", label: "好奇" },
  { key: "caution", label: "谨慎" },
  { key: "warmth", label: "亲近" },
  { key: "diligence", label: "勤勉" },
  { key: "generosity", label: "慷慨" },
];

export function roleOf(agent: Agent, day: number) {
  if (!agent.alive) return "已故";
  const y = ageYears(agent, day);
  if (y < 3) return "婴孩";
  if (y < 12) return "孩子";
  if (agent.bearing) return "孕育中";
  if (agent.harvests >= 2 || (agent.knowledge.includes("planting") && agent.experiments >= 2)) return "耕作者";
  if (agent.builds >= 2) return "筑居者";
  if (agent.taught >= 3) return "传授者";
  if (agent.steps > 80 && agent.traits.curiosity > 0.62) return "探路者";
  if (agent.childrenIds.length > 0 && agent.traits.warmth > 0.55) return "照护者";
  if (y < 18) return "少年";
  return "居民";
}

export function stageCopy(agent: Agent, day: number) {
  const y = ageYears(agent, day);
  if (y < 3) return "你还走不稳。世界是声音、温度，和总在旁边的脸。";
  if (y < 6) return "你开始记住谁对你好，也开始伸手去抓地上的东西。";
  if (y < 12) return "你可以跟着家里人学，也可以自己跑远一点。";
  if (y < 18) return "你的选择会留在地上：吃掉的、种下的、搭起来的。";
  if (y < 60) return "你是这里的一个成年人。没有人会替你过完这一生。";
  return "身体慢了。你走过的路还在，认识你的人也还在。";
}

export function living(world: World) {
  return world.agents.filter((a) => a.alive);
}

export function findAgent(world: World, id?: string | null) {
  if (!id) return undefined;
  return world.agents.find((a) => a.id === id);
}

export function tileIndex(world: World, x: number, y: number) {
  return y * world.width + x;
}

export function inBounds(world: World, x: number, y: number) {
  return x >= 0 && y >= 0 && x < world.width && y < world.height;
}

export function passable(world: World, x: number, y: number) {
  return inBounds(world, x, y) && world.tiles[tileIndex(world, x, y)]!.biome !== "water";
}

export function manhattan(ax: number, ay: number, bx: number, by: number) {
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

export interface WorldGlance {
  pop: number;
  dead: number;
  huts: number;
  stores: number;
  farms: number;
  plants: number;
  stored: number;
  carried: number;
  known: number;
}

export function glance(world: World): WorldGlance {
  let huts = 0;
  let stores = 0;
  let farms = 0;
  let plants = 0;
  let stored = 0;
  for (const t of world.tiles) {
    if (t.structure === "hut") huts++;
    if (t.structure === "store") stores++;
    if (t.farm > 0) farms++;
    plants += t.plants;
    if (t.structure === "store") stored += t.stored;
  }
  const alive = living(world);
  const known = KNOWLEDGE_ORDER.filter((k) => world.firsts[k]).length;
  return {
    pop: alive.length,
    dead: world.agents.length - alive.length,
    huts,
    stores,
    farms,
    plants: Math.round(plants),
    stored,
    carried: alive.reduce((s, a) => s + a.food, 0),
    known,
  };
}

export const INTENT_OPTIONS: { id: World["playerIntent"]; label: string; detail: string }[] = [
  { id: "kin", label: "跟着家人", detail: "留在亲近的人身边，照应小孩。" },
  { id: "forage", label: "去找吃的", detail: "把肚子放在别的事情前面。" },
  { id: "explore", label: "四处看看", detail: "往没走过的地方走。" },
  { id: "work", label: "动手做事", detail: "捡树枝、种地、搭屋子、把食物存好。" },
  { id: "social", label: "去找人", detail: "说话、结伴、把会的东西教出去。" },
  { id: "study", label: "试一点新的", detail: "把种子埋进土，或把石头绑到木头上。" },
  { id: "share", label: "分给别人", detail: "手里有余的，就分出去或存进仓里。" },
];
