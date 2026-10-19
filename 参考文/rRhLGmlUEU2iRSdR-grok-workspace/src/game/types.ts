export type Biome = "grass" | "forest" | "water" | "hill" | "wet" | "sand";

export type KnowledgeId = "edible" | "planting" | "shelter" | "storage" | "stone_tools";

export type Season = "spring" | "summer" | "autumn" | "winter";

export type Weather = "clear" | "rain" | "storm" | "frost" | "drought";

export type Act =
  | "eat"
  | "forage"
  | "wood"
  | "stone"
  | "rest"
  | "explore"
  | "plant"
  | "tend"
  | "build"
  | "store"
  | "deposit"
  | "withdraw"
  | "social"
  | "care"
  | "follow"
  | "craft";

export type Intent = "kin" | "forage" | "explore" | "work" | "social" | "study" | "share";

export type PlayerPhase = "observer" | "waiting" | "living" | "ended";

export type ChronicleKind = "discovery" | "settlement" | "life" | "crisis" | "bond" | "world";

export interface Traits {
  curiosity: number;
  caution: number;
  warmth: number;
  diligence: number;
  generosity: number;
}

export interface Memory {
  day: number;
  text: string;
  importance: number;
  kind: "event" | "person" | "knowledge";
}

export interface Tile {
  biome: Biome;
  fertility: number;
  moisture: number;
  plants: number;
  wood: number;
  stone: number;
  farm: number;
  farmOwner?: string;
  structure: "none" | "hut" | "store";
  structureOwner?: string;
  stored: number;
  traffic: number;
}

export interface Agent {
  id: string;
  name: string;
  surname: string;
  given: string;
  birthDay: number;
  deathDay?: number;
  deathCause?: string;
  sex: "f" | "m";
  traits: Traits;
  hunger: number;
  energy: number;
  health: number;
  x: number;
  y: number;
  food: number;
  wood: number;
  stone: number;
  seeds: number;
  knowledge: KnowledgeId[];
  memories: Memory[];
  relations: Record<string, number>;
  goal: string;
  homeX?: number;
  homeY?: number;
  parentIds: string[];
  partnerId?: string;
  bearing?: { withId: string; due: number };
  lastBirth: number;
  isPlayer: boolean;
  alive: boolean;
  lastText: string;
  meals: number;
  experiments: number;
  taught: number;
  builds: number;
  harvests: number;
  shares: number;
  steps: number;
  childrenIds: string[];
  hue: number;
  seenBiomes: Biome[];
}

export interface ChronicleEvent {
  id: string;
  day: number;
  title: string;
  detail: string;
  kind: ChronicleKind;
  agentIds: string[];
}

export interface Notice {
  day: number;
  text: string;
}

export interface YearMark {
  year: number;
  pop: number;
  huts: number;
  farms: number;
  known: number;
}

export interface PastLife {
  name: string;
  birthDay: number;
  deathDay: number;
  cause: string;
  summary: string;
}

export interface World {
  v: 1;
  seed: number;
  day: number;
  width: number;
  height: number;
  tiles: Tile[];
  agents: Agent[];
  chronicle: ChronicleEvent[];
  notices: Notice[];
  firsts: Partial<Record<KnowledgeId, { agentId: string; day: number }>>;
  milestones: {
    share?: number;
    settlement?: number;
    birth?: number;
    death?: number;
  };
  settlement?: { name: string; x: number; y: number };
  nextId: number;
  nextEvent: number;
  weather: Weather;
  weatherLeft: number;
  rngState: number;
  playerId?: string;
  playerPhase: PlayerPhase;
  playerIntent: Intent;
  playerOverride: Act | null;
  lifeLog: { day: number; text: string }[];
  pastLives: PastLife[];
  lastVignetteBucket: number;
  nextBirthDay: number;
  yearMarks: YearMark[];
  extinctNoted: boolean;
}

export interface ScoredAct {
  act: Act;
  w: number;
  label: string;
  detail: string;
}
