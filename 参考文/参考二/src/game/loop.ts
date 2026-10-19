import { drawWorld, view } from "./render";
import { saveCurrent, SPEED_DAY, useGame, type Speed } from "./store";
import { stepDay } from "./world";

let started = false;
let lastSave = 0;

function capFor(speed: Speed) {
  if (speed === "decade") return 28;
  if (speed === "year") return 12;
  return 2;
}

export function ensureLoop() {
  if (started || typeof window === "undefined") return;
  started = true;
  let last = performance.now();
  let acc = 0;
  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const state = useGame.getState();
    view.selectedId = state.selectedId;
    view.follow = state.follow;
    view.names = state.names;
    const world = state.world;
    if (state.phase === "play" && world && state.speed !== "pause") {
      const dayLen = SPEED_DAY[state.speed];
      acc += dt;
      const cap = capFor(state.speed);
      let n = 0;
      let pauseFor: Speed | null = null;
      const beforeChoice = world.pendingChoice;
      const beforeEpitaph = world.epitaph;
      while (acc >= dayLen && n < cap) {
        const fine = state.speed === "watch" || state.speed === "season";
        stepDay(world, { fine });
        acc -= dayLen;
        n++;
        if (world.epitaph && !beforeEpitaph) {
          pauseFor = state.speed;
          break;
        }
        if (world.pendingChoice && !beforeChoice && fine) {
          pauseFor = state.speed;
          break;
        }
      }
      if (n > 0) {
        const patch: { revision: number; speed?: Speed; speedBefore?: Speed } = {
          revision: state.revision + n,
        };
        if (pauseFor) {
          patch.speed = "pause";
          patch.speedBefore = pauseFor;
          acc = 0;
        }
        useGame.setState(patch);
        if (now - lastSave > 2500) {
          lastSave = now;
          saveCurrent();
        }
      }
    } else {
      acc = 0;
    }
    if (view.canvas && world && state.phase === "play") drawWorld(view.canvas, world, now, dt);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
