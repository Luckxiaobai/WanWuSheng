import { createServer } from "vite";

const server = await createServer({
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "error",
});

const created = await server.ssrLoadModule("/src/game/createWorld.ts");
const sim = await server.ssrLoadModule("/src/game/simulate.ts");
const fmt = await server.ssrLoadModule("/src/game/format.ts");

const world = created.createWorld(328);
const samples = [30, 90, 180, 270, 360, 720, 1080, 1800, 3600];
let cursor = 0;
for (const day of samples) {
  sim.stepDays(world, day - cursor);
  cursor = day;
  const g = fmt.glance(world);
  const alive = world.agents.filter((a) => a.alive);
  console.log(
    `\n== day ${world.day} ${fmt.dateParts(world.day).label} pop ${g.pop} huts ${g.huts} farms ${g.farms} stores ${g.stores} known ${g.known} food ${g.carried}+${g.stored}`,
  );
  for (const a of alive) {
    console.log(
      `  ${a.name} hung ${Math.round(a.hunger)} en ${Math.round(a.energy)} hp ${Math.round(a.health)} food ${a.food} wood ${a.wood} seed ${a.seeds} know ${a.knowledge.join(",") || "-"} | ${a.lastText}`,
    );
  }
  const dead = world.agents.filter((a) => !a.alive);
  if (dead.length) console.log("  dead:", dead.map((a) => `${a.name}:${a.deathCause}`).join(", "));
}
console.log("\nCHRONICLE");
for (const e of world.chronicle) {
  console.log(`- [${e.kind}] d${e.day} ${e.title} — ${e.detail}`);
}
await server.close();
