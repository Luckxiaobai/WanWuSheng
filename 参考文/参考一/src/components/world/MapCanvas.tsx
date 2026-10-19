import { useEffect, useRef, useState } from "react";
import { TILE, drawWorld, fitCamera, screenToTile, type Camera } from "@/game/drawMap";
import { living } from "@/game/format";
import { useGame } from "@/game/store";
import type { Biome } from "@/game/types";

const BIOME_LABEL: Record<Biome, string> = {
  grass: "草地",
  forest: "林地",
  water: "河流",
  hill: "坡地",
  wet: "湿地",
  sand: "干地",
};

export function MapCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const camRef = useRef<Camera>({ x: 0, y: 0, zoom: 1 });
  const [hover, setHover] = useState<string>("");
  const [names, setNames] = useState(true);
  const fitted = useRef<number | null>(null);
  const world = useGame((s) => s.world);
  const selectedId = useGame((s) => s.selectedId);
  const focusTick = useGame((s) => s.focusTick);
  const worldRef = useRef(world);
  const selectedRef = useRef(selectedId);
  const namesRef = useRef(names);
  worldRef.current = world;
  selectedRef.current = selectedId;
  namesRef.current = names;

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const paint = (time: number) => {
      const current = worldRef.current;
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, rect.width);
      const h = Math.max(1, rect.height);
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (current) {
        if (fitted.current !== current.seed) {
          camRef.current = fitCamera(w, h, current);
          fitted.current = current.seed;
        }
        drawWorld(ctx, current, camRef.current, w, h, selectedRef.current, reduce ? 0 : time, namesRef.current);
      }
      raf = requestAnimationFrame(paint);
    };
    raf = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    if (!focusTick) return;
    const current = worldRef.current;
    const wrap = wrapRef.current;
    if (!current || !wrap || !selectedId) return;
    const agent = current.agents.find((a) => a.id === selectedId);
    if (!agent) return;
    const rect = wrap.getBoundingClientRect();
    const size = TILE * camRef.current.zoom;
    camRef.current = {
      ...camRef.current,
      x: rect.width / 2 - (agent.x + 0.5) * size,
      y: rect.height / 2 - (agent.y + 0.5) * size,
    };
  }, [focusTick, selectedId]);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = wrap.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const cam = camRef.current;
      const next = Math.max(0.42, Math.min(2.8, cam.zoom * (e.deltaY > 0 ? 0.92 : 1.08)));
      const k = next / cam.zoom;
      camRef.current = { zoom: next, x: mx - (mx - cam.x) * k, y: my - (my - cam.y) * k };
    };
    wrap.addEventListener("wheel", onWheel, { passive: false });
    return () => wrap.removeEventListener("wheel", onWheel);
  }, []);

  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);

  function localPoint(e: React.PointerEvent) {
    const rect = wrapRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function pick(px: number, py: number) {
    const current = worldRef.current;
    if (!current) return;
    const tile = screenToTile(camRef.current, px, py);
    if (tile.x < 0 || tile.y < 0 || tile.x >= current.width || tile.y >= current.height) {
      setHover("");
      return;
    }
    const cell = current.tiles[tile.y * current.width + tile.x]!;
    const who = living(current).filter((a) => a.x === tile.x && a.y === tile.y);
    const struct = cell.structure === "hut" ? " · 屋子" : cell.structure === "store" ? " · 储藏" : "";
    const farm = cell.farm > 0 ? " · 田" : "";
    setHover(`${BIOME_LABEL[cell.biome]}${struct}${farm}${who.length ? " · " + who.map((a) => a.name).join("、") : ""}`);
    return who;
  }

  return (
    <div ref={wrapRef} className="relative min-h-0 min-w-0 flex-1 touch-none bg-bg">
      <canvas
        ref={canvasRef}
        className="h-full w-full"
        onPointerDown={(e) => {
          const p = localPoint(e);
          drag.current = { x: p.x, y: p.y, cx: camRef.current.x, cy: camRef.current.y, moved: false };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const p = localPoint(e);
          if (drag.current) {
            const dx = p.x - drag.current.x;
            const dy = p.y - drag.current.y;
            if (Math.hypot(dx, dy) > 4) drag.current.moved = true;
            camRef.current = { ...camRef.current, x: drag.current.cx + dx, y: drag.current.cy + dy };
          } else {
            pick(p.x, p.y);
          }
        }}
        onPointerUp={(e) => {
          const p = localPoint(e);
          const moved = drag.current?.moved;
          drag.current = null;
          if (moved) return;
          const who = pick(p.x, p.y);
          if (who && who.length) {
            const current = useGame.getState().selectedId;
            const idx = who.findIndex((a) => a.id === current);
            const next = who[(idx + 1) % who.length]!;
            useGame.getState().select(next.id);
          }
        }}
      />
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
        <p className="max-w-[16rem] rounded-lg bg-bg/80 px-2 py-1 text-xs text-muted">{hover || "拖动看土地，点一个人。"}</p>
      </div>
      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 p-3">
        <p className="pointer-events-none text-xs text-muted">草地、河、林、坡。屋子和田出现之后，才算他们的。</p>
        <button
          type="button"
          className="pointer-events-auto min-h-11 rounded-lg border border-line bg-surface px-3 text-sm text-fg"
          onClick={() => setNames((v) => !v)}
        >
          {names ? "隐藏名字" : "显示名字"}
        </button>
      </div>
    </div>
  );
}
