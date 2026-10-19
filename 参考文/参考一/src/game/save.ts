import type { World } from "./types";

const KEY = "wanwusheng.v2";

export function saveWorld(world: World) {
  try {
    localStorage.setItem(KEY, JSON.stringify(world));
  } catch {
    /* full storage should not break the sim */
  }
}

export function loadWorld(): World | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const world = JSON.parse(raw) as World;
    if (world?.v !== 1 || !Array.isArray(world.tiles) || !Array.isArray(world.agents)) return null;
    return world;
  } catch {
    return null;
  }
}
