export const MAP_W = 42;
export const MAP_H = 30;
export const DAYS_PER_YEAR = 360;
export const SEASON_LEN = 90;

export type Terrain = "water" | "bank" | "meadow" | "forest" | "hill";
export type KnowKey = "forage" | "plant" | "camp" | "hut" | "stone";
export type TaskType =
  | "forage"
  | "explore"
  | "rest"
  | "gather_wood"
  | "gather_stone"
  | "build"
  | "plant"
  | "talk"
  | "follow"
  | "drink"
  | "harvest"
  | "care";

export type SeasonName = "春" | "夏" | "秋" | "冬";

export interface Tile {
  terrain: Terrain;
  ford?: boolean;
  fertility: number;
  moisture: number;
  plants: number;
  wood: number;
  stone: number;
  farm: number;
  farmerId?: string;
  shelter: 0 | 1 | 2;
  cache: number;
  traffic: number;
}

export interface Memory {
  year: number;
  text: string;
  kind: "event" | "person" | "knowledge";
  aboutId?: string;
}

export interface Task {
  type: TaskType;
  x: number;
  y: number;
  days: number;
  targetId?: string;
  shelterLevel?: 1 | 2;
}

export interface Person {
  id: string;
  name: string;
  surname: string;
  given: string;
  sex: "f" | "m";
  x: number;
  y: number;
  age: number;
  alive: boolean;
  hunger: number;
  energy: number;
  warmth: number;
  health: number;
  curiosity: number;
  caution: number;
  kindness: number;
  sociability: number;
  craft: number;
  food: number;
  wood: number;
  stone: number;
  seeds: number;
  know: Record<KnowKey, boolean>;
  goal: string;
  motherId?: string;
  fatherId?: string;
  partnerId?: string;
  pregnantDays?: number;
  otherParentId?: string;
  birthCooldown: number;
  memories: Memory[];
  daysStarving: number;
  daysCold: number;
  homeX?: number;
  homeY?: number;
  isPlayer?: boolean;
  intent?: string;
  lifespan: number;
  robe: number;
  task: Task | null;
  adultNoted: boolean;
  cause?: string;
}

export interface ChronicleEvent {
  id: number;
  day: number;
  year: number;
  kind: string;
  text: string;
  important: boolean;
}

export interface Settlement {
  id: string;
  name: string;
  x: number;
  y: number;
  year: number;
  founderId: string;
}

export interface TechOrigin {
  key: KnowKey;
  year: number;
  byId: string;
  innate?: boolean;
  taught: number;
}

export interface ArchiveEntry {
  id: string;
  name: string;
  sex: "f" | "m";
  birthYear: number;
  deathYear: number;
  age: number;
  x: number;
  y: number;
  motherId?: string;
  fatherId?: string;
  partnerId?: string;
  cause: string;
  memories: Memory[];
  isPlayer?: boolean;
  robe: number;
}

export interface ChoiceOption {
  id: string;
  label: string;
  detail: string;
}

export interface PendingChoice {
  prompt: string;
  options: ChoiceOption[];
}

export interface Epitaph {
  name: string;
  years: number;
  cause: string;
  line: string;
  birthYear: number;
  deathYear: number;
}

export interface World {
  seed: number;
  seedLabel: string;
  rng: number;
  day: number;
  nextId: number;
  nextEvent: number;
  tiles: Tile[];
  people: Person[];
  archive: ArchiveEntry[];
  bonds: Record<string, number>;
  chronicle: ChronicleEvent[];
  settlements: Settlement[];
  techs: TechOrigin[];
  playerId: string | null;
  awaitingBirth: boolean;
  pendingChoice: PendingChoice | null;
  epitaph: Epitaph | null;
  lastFamineYear: number;
  chime: number;
  yearBirths: number;
  yearDeaths: number;
  firstQuarrel: boolean;
}
