import { useEffect } from "react";
import { BookOpen, Eye, Globe2, ScrollText, UserRound } from "lucide-react";
import { dateParts, glance, weatherName } from "@/game/format";
import { saveWorld } from "@/game/save";
import { useGame, type Speed, type Tab } from "@/game/store";
import { MapCanvas } from "./MapCanvas";
import { SidePanel } from "./SidePanel";

const SPEEDS: { id: Speed; label: string }[] = [
  { id: 0, label: "暂停" },
  { id: 1, label: "度日" },
  { id: 2, label: "流转" },
  { id: 3, label: "推演" },
];

const MOBILE: { id: Tab; label: string; icon: typeof Eye }[] = [
  { id: "map", label: "地图", icon: Globe2 },
  { id: "scene", label: "此刻", icon: Eye },
  { id: "person", label: "人物", icon: UserRound },
  { id: "history", label: "史记", icon: ScrollText },
  { id: "life", label: "一生", icon: BookOpen },
];

export function WorldApp() {
  const boot = useGame((s) => s.boot);
  const booted = useGame((s) => s.booted);
  const world = useGame((s) => s.world);
  const speed = useGame((s) => s.speed);
  const tab = useGame((s) => s.tab);
  const setSpeed = useGame((s) => s.setSpeed);
  const setTab = useGame((s) => s.setTab);

  useEffect(() => {
    boot();
  }, [boot]);

  useEffect(() => {
    let raf = 0;
    let acc = 0;
    let sinceSave = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const state = useGame.getState();
      if (state.booted && state.world) {
        const rate = state.speed === 0 ? 0 : state.speed === 1 ? 1.7 : state.speed === 2 ? 8 : 32;
        if (rate > 0) {
          acc += dt * rate;
          let n = Math.floor(acc);
          if (n > 24) {
            n = 24;
            acc = 0;
          } else acc -= n;
          if (n > 0) state.step(n);
          sinceSave += dt;
          if (sinceSave > 2.5) {
            sinceSave = 0;
            const latest = useGame.getState().world;
            if (latest) saveWorld(latest);
          }
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.code !== "Space") return;
      e.preventDefault();
      const current = useGame.getState().speed;
      useGame.getState().setSpeed(current === 0 ? 1 : 0);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!booted || !world) {
    return (
      <main className="flex h-dvh flex-col items-center justify-center bg-bg px-6 text-center text-fg">
        <p className="font-display text-4xl">万物生</p>
        <p className="mt-3 text-sm text-muted">土地正在醒来。</p>
      </main>
    );
  }

  const date = dateParts(world.day);
  const g = glance(world);
  const mapHidden = tab !== "map";

  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-bg text-fg">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-3 py-2">
        <div className="min-w-0">
          <h1 className="font-display text-xl leading-none">万物生</h1>
          <p className="mt-1 text-xs text-muted">{date.label}</p>
        </div>
        <p className="min-w-0 text-sm text-muted">
          {weatherName(world.weather)} · {world.settlement?.name ?? "无聚落"} · {g.pop} 人
          {speed > 0 ? <span className="ml-2 inline-block h-1.5 w-1.5 rounded-full bg-accent align-middle" /> : null}
        </p>
        <div className="flex w-full gap-1 sm:ml-auto sm:w-auto">
          {SPEEDS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSpeed(s.id)}
              className={`min-h-11 flex-1 rounded-lg px-3 text-sm sm:flex-none ${speed === s.id ? "bg-fg text-ink" : "bg-surface text-muted"}`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <div className={mapHidden ? "hidden min-w-0 md:flex md:flex-1" : "flex min-w-0 flex-1"}>
          <MapCanvas />
        </div>
        <div className={mapHidden ? "flex min-w-0 flex-1 md:flex-none" : "hidden md:flex"}>
          <SidePanel />
        </div>
      </div>

      <nav className="grid grid-cols-5 border-t border-line bg-surface md:hidden">
        {MOBILE.map((item) => {
          const Icon = item.icon;
          const on = tab === item.id || (item.id === "scene" && tab === "world");
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs ${on ? "text-fg" : "text-muted"}`}
            >
              <Icon className="size-5" strokeWidth={1.75} />
              {item.label}
            </button>
          );
        })}
      </nav>
    </main>
  );
}
