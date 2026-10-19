import { create } from "zustand";
import { applyChoice, createWorld } from "./world";
import { MAP_H, MAP_W, type World } from "./types";
import { view } from "./render";

export type Speed = "pause" | "watch" | "season" | "year" | "decade";
export type Tab = "place" | "person" | "people" | "history" | "life";

export const SPEED_DAY: Record<Exclude<Speed, "pause">, number> = {
  watch: 0.5,
  season: 0.08,
  year: 0.015,
  decade: 0.0032,
};

const KEY = "wansheng.v1";

interface SaveShape {
  v: 1;
  world: World;
  speed: Speed;
}

export interface GameStore {
  phase: "title" | "play";
  world: World | null;
  speed: Speed;
  speedBefore: Speed;
  revision: number;
  selectedId: string | null;
  selectedTile: { x: number; y: number } | null;
  tab: Tab;
  follow: boolean;
  names: boolean;
  hasSave: boolean;
  ready: boolean;
  boot: () => void;
  begin: (seed: string) => void;
  continueSave: () => void;
  setSpeed: (speed: Speed) => void;
  selectPerson: (id: string) => void;
  selectTile: (x: number, y: number) => void;
  setTab: (tab: Tab) => void;
  toggleFollow: () => void;
  toggleNames: () => void;
  choose: (id: string) => void;
  dismissEpitaph: (waitNext: boolean) => void;
  setAwaiting: (on: boolean) => void;
  saveNow: () => void;
}

function persist(world: World, speed: Speed) {
  try {
    const data: SaveShape = { v: 1, world, speed };
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* ignore quota */
  }
}

function readSave(): SaveShape | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as SaveShape;
    if (data?.v !== 1 || !data.world || data.world.tiles?.length !== MAP_W * MAP_H) return null;
    if (!Array.isArray(data.world.people)) return null;
    return data;
  } catch {
    return null;
  }
}

export const useGame = create<GameStore>((set, get) => ({
  phase: "title",
  world: null,
  speed: "season",
  speedBefore: "season",
  revision: 0,
  selectedId: null,
  selectedTile: null,
  tab: "place",
  follow: false,
  names: true,
  hasSave: false,
  ready: false,
  boot: () => set({ hasSave: !!readSave(), ready: true }),
  begin: (seed: string) => {
    const world = createWorld(seed);
    view.follow = false;
    set({
      phase: "play",
      world,
      speed: "season",
      speedBefore: "season",
      revision: 1,
      selectedId: world.people[0]?.id ?? null,
      selectedTile: null,
      tab: "place",
      follow: false,
      hasSave: true,
    });
    persist(world, "season");
  },
  continueSave: () => {
    const data = readSave();
    if (!data) return;
    set({
      phase: "play",
      world: data.world,
      speed: data.speed === "pause" ? "season" : data.speed,
      speedBefore: "season",
      revision: 1,
      selectedId: data.world.playerId ?? data.world.people[0]?.id ?? null,
      selectedTile: null,
      tab: data.world.playerId ? "life" : "place",
      hasSave: true,
    });
  },
  setSpeed: (speed) => set({ speed }),
  selectPerson: (id) => set({ selectedId: id, selectedTile: null, tab: "person" }),
  selectTile: (x, y) => set({ selectedTile: { x, y }, selectedId: null, tab: "place" }),
  setTab: (tab) => set({ tab }),
  toggleFollow: () => {
    const follow = !get().follow;
    view.follow = follow;
    set({ follow });
  },
  toggleNames: () => {
    const names = !get().names;
    view.names = names;
    set({ names });
  },
  choose: (id) => {
    const world = get().world;
    if (!world) return;
    applyChoice(world, id);
    const resume = get().speedBefore === "pause" ? "season" : get().speedBefore;
    set({ speed: resume, revision: get().revision + 1 });
    persist(world, resume);
  },
  dismissEpitaph: (waitNext) => {
    const world = get().world;
    if (!world) return;
    world.epitaph = null;
    world.playerId = null;
    world.awaitingBirth = waitNext;
    const resume = get().speedBefore === "pause" ? "watch" : get().speedBefore;
    set({ speed: resume, tab: waitNext ? "life" : "history", revision: get().revision + 1 });
    persist(world, resume);
  },
  setAwaiting: (on) => {
    const world = get().world;
    if (!world) return;
    if (on && world.people.some((p) => p.isPlayer && p.alive)) return;
    world.awaitingBirth = on;
    if (!on && !world.people.some((p) => p.isPlayer)) world.playerId = null;
    set({ revision: get().revision + 1, tab: "life" });
    persist(world, get().speed);
  },
  saveNow: () => {
    const world = get().world;
    if (world) persist(world, get().speed);
  },
}));

export function saveCurrent() {
  const { world, speed } = useGame.getState();
  if (world) persist(world, speed);
}

export { readSave };
