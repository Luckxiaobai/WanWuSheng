import { create } from "zustand";
import { createWorld } from "./createWorld";
import { ageYears, findAgent, living } from "./format";
import { saveWorld, loadWorld } from "./save";
import { incarnate, stepDays } from "./simulate";
import type { Act, Intent, World } from "./types";

export type Speed = 0 | 1 | 2 | 3;
export type Tab = "map" | "scene" | "person" | "history" | "world" | "life";

interface GameState {
  world: World | null;
  booted: boolean;
  speed: Speed;
  tab: Tab;
  selectedId: string | null;
  focusTick: number;
  choosing: boolean;
  boot: () => void;
  step: (n: number) => void;
  setSpeed: (speed: Speed) => void;
  select: (id: string | null, focus?: boolean) => void;
  setTab: (tab: Tab) => void;
  setIntent: (intent: Intent) => void;
  queueAct: (act: Act) => void;
  waitBirth: () => void;
  cancelWait: () => void;
  enterInfant: (id: string) => void;
  backToWatching: () => void;
  newWorld: (seed: number) => void;
  setChoosing: (choosing: boolean) => void;
}

function commit(world: World) {
  return { ...world, tiles: world.tiles, agents: world.agents.slice() };
}

export const useGame = create<GameState>((set, get) => ({
  world: null,
  booted: false,
  speed: 1,
  tab: "scene",
  selectedId: null,
  focusTick: 0,
  choosing: false,
  boot: () => {
    if (get().booted) return;
    const saved = loadWorld();
    const world = saved ?? createWorld((Date.now() % 99991) + 3);
    const selected = world.playerId ?? living(world)[0]?.id ?? null;
    set({ world, booted: true, selectedId: selected });
  },
  step: (n) => {
    const world = get().world;
    if (!world || n <= 0) return;
    stepDays(world, n);
    const extinct = living(world).length === 0;
    set({
      world: commit(world),
      speed: extinct ? 0 : get().speed,
    });
  },
  setSpeed: (speed) => set({ speed }),
  select: (id, focus) => {
    const narrow = typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;
    set({
      selectedId: id,
      tab: narrow && id ? "person" : get().tab,
      focusTick: focus ? get().focusTick + 1 : get().focusTick,
    });
  },
  setTab: (tab) => set({ tab }),
  setIntent: (intent) => {
    const world = get().world;
    if (!world) return;
    world.playerIntent = intent;
    set({ world: commit(world) });
  },
  queueAct: (act) => {
    const world = get().world;
    if (!world) return;
    world.playerOverride = act;
    if (get().speed === 0) stepDays(world, 1);
    set({ world: commit(world), choosing: false });
  },
  waitBirth: () => {
    const world = get().world;
    if (!world) return;
    if (world.playerPhase === "living") {
      const player = findAgent(world, world.playerId);
      if (player?.alive) return;
    }
    world.playerPhase = "waiting";
    world.lifeLog.push({ day: world.day, text: "你在世界边缘等待。下一次出生，会是你。你不能挑选父母。" });
    set({ world: commit(world), tab: "life" });
  },
  cancelWait: () => {
    const world = get().world;
    if (!world || world.playerPhase !== "waiting") return;
    world.playerPhase = world.pastLives.length ? "ended" : "observer";
    set({ world: commit(world) });
  },
  enterInfant: (id) => {
    const world = get().world;
    if (!world) return;
    const child = findAgent(world, id);
    if (!child?.alive || child.isPlayer) return;
    if (ageYears(child, world.day) >= 1) return;
    const current = findAgent(world, world.playerId);
    if (current?.alive && world.playerPhase === "living") return;
    incarnate(world, child, false);
    set({ world: commit(world), selectedId: child.id, tab: "life" });
  },
  backToWatching: () => {
    const world = get().world;
    if (!world || world.playerPhase === "living") return;
    world.playerPhase = "observer";
    set({ world: commit(world), tab: "scene" });
  },
  newWorld: (seed) => {
    const world = createWorld(seed);
    saveWorld(world);
    set({
      world,
      selectedId: living(world)[0]?.id ?? null,
      speed: 1,
      tab: "scene",
      choosing: false,
      focusTick: get().focusTick + 1,
    });
  },
  setChoosing: (choosing) => set({ choosing }),
}));
