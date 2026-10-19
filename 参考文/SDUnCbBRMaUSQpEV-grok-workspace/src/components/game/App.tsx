import { useEffect, useRef, useState, type ReactNode } from "react";
import { BASE, frameWorld, hitTest, view } from "@/game/render";
import { ensureLoop } from "@/game/loop";
import { playChime, unlockAudio } from "@/game/audio";
import { TECH_NAME, dateLabel, personById } from "@/game/helpers";
import { useGame, type Speed, type Tab } from "@/game/store";
import { innerVoice, worldPulse } from "@/game/world";
import { MAP_W, type KnowKey, type Person, type World } from "@/game/types";

const SPEEDS: Array<{ id: Speed; label: string }> = [
  { id: "pause", label: "暂停" },
  { id: "watch", label: "注视" },
  { id: "season", label: "四季" },
  { id: "year", label: "纪年" },
  { id: "decade", label: "十年" },
];

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "place", label: "此地" },
  { id: "person", label: "此人" },
  { id: "people", label: "众人" },
  { id: "history", label: "史记" },
  { id: "life", label: "此生" },
];

const TERRAIN: Record<string, string> = {
  water: "水流",
  bank: "河岸",
  meadow: "草地",
  forest: "林地",
  hill: "坡地",
};

export function App() {
  const phase = useGame((s) => s.phase);
  const ready = useGame((s) => s.ready);
  useEffect(() => {
    useGame.getState().boot();
    ensureLoop();
  }, []);
  if (!ready || phase === "title") return <Title showContinue={ready && useGame.getState().hasSave} />;
  return <Play />;
}

function Title({ showContinue }: { showContinue: boolean }) {
  const [seed, setSeed] = useState("");
  const hasSave = useGame((s) => s.hasSave);
  return (
    <main className="safe-top safe-bottom flex h-dvh flex-col overflow-auto bg-bg text-fg">
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-8 px-5 py-10">
        <div className="title-rise flex flex-col gap-4">
          <p className="text-xs tracking-widest text-faint">一个自己长出来的世界</p>
          <h1 className="text-3xl font-medium text-fg">万物生</h1>
          <div className="flex max-w-prose flex-col gap-3 text-sm leading-relaxed text-muted">
            <p>没有写好的文明，也没有规定好的剧情。一开始只有土地、水、植物，和几个已经会思考的人。</p>
            <p>他们自己找吃的、试种子、搭遮蔽、结伴、争吵、生孩子。你不是神，不能命令他们。</p>
            <p>你可以看着世界长大，也可以在下一次出生时，成为其中一个生命。</p>
          </div>
        </div>
        <form
          className="title-rise flex flex-col gap-3"
          style={{ animationDelay: "80ms" }}
          onSubmit={(e) => {
            e.preventDefault();
            unlockAudio();
            useGame.getState().begin(seed);
          }}
        >
          <label className="flex flex-col gap-2 text-sm text-muted">
            世界种子
            <input
              value={seed}
              onChange={(e) => setSeed(e.target.value)}
              placeholder="留空则随机"
              className="min-h-11 rounded-md border border-border bg-elevated px-3 text-fg outline-none focus:border-fg"
            />
          </label>
          <button className="btn btn-primary" type="submit">
            让世界开始
          </button>
          {(showContinue || hasSave) && (
            <button
              className="btn"
              type="button"
              onClick={() => {
                unlockAudio();
                useGame.getState().continueSave();
              }}
            >
              回到未完成的世界
            </button>
          )}
        </form>
      </div>
    </main>
  );
}

function Play() {
  const revision = useGame((s) => s.revision);
  const speed = useGame((s) => s.speed);
  const tab = useGame((s) => s.tab);
  const selectedId = useGame((s) => s.selectedId);
  const follow = useGame((s) => s.follow);
  const names = useGame((s) => s.names);
  const world = useGame.getState().world;
  const [onlyBig, setOnlyBig] = useState(false);
  const [confirmNew, setConfirmNew] = useState(false);
  const chimeRef = useRef(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.code === "Space") {
        e.preventDefault();
        const s = useGame.getState();
        s.setSpeed(s.speed === "pause" ? "season" : "pause");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!world) return;
    if (world.chime > chimeRef.current) {
      chimeRef.current = world.chime;
      playChime();
    }
  }, [revision, world]);

  if (!world) return null;
  const date = dateLabel(world.day);
  const pop = world.people.length;
  const pulse = worldPulse(world);

  return (
    <main className="relative flex h-dvh flex-col bg-bg text-fg">
      <header className="safe-top flex flex-col gap-2 border-b border-border px-3 pb-2">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg font-medium">万物生</h1>
            <p className="text-xs text-muted tabular-nums">
              第 {date.year} 年 · {date.season} · 第 {date.day} 日 · {pop} 人
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <button className="btn" type="button" onClick={() => useGame.getState().saveNow()}>
              记下
            </button>
            <button className="btn" type="button" onClick={() => setConfirmNew(true)}>
              新世界
            </button>
          </div>
        </div>
        <div className="flex gap-1 overflow-x-auto rounded-md bg-elevated p-1">
          {SPEEDS.map((s) => (
            <button
              key={s.id}
              type="button"
              className="seg"
              data-active={speed === s.id}
              onClick={() => useGame.getState().setSpeed(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
        <p className="text-sm leading-snug text-muted">{pulse}</p>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <MapPane />
        <aside className="safe-bottom flex max-h-[46dvh] min-h-0 flex-col border-t border-border md:max-h-none md:w-96 md:border-t-0 md:border-l">
          <div className="flex gap-1 overflow-x-auto px-2 py-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                className="tab-btn"
                data-active={tab === t.id}
                onClick={() => useGame.getState().setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="scroll-y min-h-0 flex-1 px-4 pb-4">
            {tab === "place" && <PlacePanel world={world} />}
            {tab === "person" && <PersonPanel world={world} id={selectedId} />}
            {tab === "people" && <PeoplePanel world={world} />}
            {tab === "history" && (
              <HistoryPanel world={world} onlyBig={onlyBig} setOnlyBig={setOnlyBig} />
            )}
            {tab === "life" && <LifePanel world={world} />}
          </div>
        </aside>
      </div>

      <div className="pointer-events-none absolute left-3 top-auto hidden" />

      {world.pendingChoice && (
        <Overlay>
          <div className="modal-card flex flex-col gap-4" role="dialog" aria-labelledby="choice-title">
            <p id="choice-title" className="text-lg leading-snug">
              {world.pendingChoice.prompt}
            </p>
            <div className="flex flex-col gap-2">
              {world.pendingChoice.options.map((op) => (
                <button
                  key={op.id}
                  type="button"
                  className="btn btn-primary justify-start text-left"
                  onClick={() => useGame.getState().choose(op.id)}
                >
                  <span className="block">{op.label}</span>
                  <span className="mt-1 block text-xs font-normal text-accent-fg opacity-70">{op.detail}</span>
                </button>
              ))}
            </div>
          </div>
        </Overlay>
      )}

      {world.epitaph && !world.pendingChoice && (
        <Overlay>
          <div className="modal-card flex flex-col gap-4" role="dialog" aria-labelledby="end-title">
            <p className="text-xs text-faint">一生</p>
            <h2 id="end-title" className="text-xl font-medium">
              {world.epitaph.name}，{world.epitaph.years} 岁
            </h2>
            <p className="text-sm leading-relaxed text-muted">
              死于{world.epitaph.cause}。生于第 {world.epitaph.birthYear} 年，止于第 {world.epitaph.deathYear} 年。
            </p>
            <p className="text-sm leading-relaxed">{world.epitaph.line}</p>
            <div className="flex flex-col gap-2">
              <button type="button" className="btn btn-primary" onClick={() => useGame.getState().dismissEpitaph(true)}>
                等下一次出生
              </button>
              <button type="button" className="btn" onClick={() => useGame.getState().dismissEpitaph(false)}>
                先看着世界
              </button>
            </div>
          </div>
        </Overlay>
      )}

      {confirmNew && (
        <Overlay>
          <div className="modal-card flex flex-col gap-4" role="dialog">
            <h2 className="text-lg">开一片新的野地？</h2>
            <p className="text-sm leading-relaxed text-muted">现在这份历史会被替换。已经记下的世界就留在这台设备上，直到新世界覆盖它。</p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setConfirmNew(false);
                  useGame.getState().begin(String(Math.floor(Math.random() * 1e9)));
                }}
              >
                仍要新世界
              </button>
              <button type="button" className="btn" onClick={() => setConfirmNew(false)}>
                留下
              </button>
            </div>
          </div>
        </Overlay>
      )}

      <HudExtras follow={follow} names={names} />
    </main>
  );
}

function Overlay({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-20 flex items-end justify-center bg-bg/80 p-4 sm:items-center">
      {children}
    </div>
  );
}

function HudExtras({ follow, names }: { follow: boolean; names: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[46dvh] z-10 flex items-end justify-between px-3 pb-3 md:bottom-4 md:left-0 md:right-96">
      <div className="pointer-events-auto flex flex-col gap-2">
        <button type="button" className="btn-tiny" aria-label="放大" onClick={() => zoom(1.12)}>
          +
        </button>
        <button type="button" className="btn-tiny" aria-label="缩小" onClick={() => zoom(1 / 1.12)}>
          −
        </button>
      </div>
      <div className="pointer-events-auto flex max-w-[70%] flex-col items-end gap-2">
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn" data-active={follow} onClick={() => useGame.getState().toggleFollow()}>
            {follow ? "镜头跟着" : "镜头自由"}
          </button>
          <button type="button" className="btn" onClick={() => useGame.getState().toggleNames()}>
            {names ? "名字开" : "名字关"}
          </button>
        </div>
        <div className="flex flex-wrap justify-end gap-2 text-xs text-muted">
          <Swatch className="bg-map-water" label="水" />
          <Swatch className="bg-map-meadow" label="草" />
          <Swatch className="bg-map-forest" label="林" />
          <Swatch className="bg-map-hill" label="坡" />
          <Swatch className="bg-map-farm" label="田" />
          <Swatch className="bg-map-hut" label="屋" />
        </div>
      </div>
    </div>
  );
}

function Swatch({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-sm bg-bg/80 px-1.5 py-1">
      <i className={`inline-block size-2.5 rounded-sm ${className}`} />
      {label}
    </span>
  );
}

function zoom(factor: number) {
  const canvas = view.canvas;
  if (!canvas) {
    view.zoom = Math.max(0.65, Math.min(2.3, view.zoom * factor));
    return;
  }
  const rect = canvas.getBoundingClientRect();
  const mx = rect.width / 2;
  const my = rect.height / 2;
  const wx = (mx - view.camX) / (BASE * view.zoom);
  const wy = (my - view.camY) / (BASE * view.zoom);
  view.zoom = Math.max(0.65, Math.min(2.3, view.zoom * factor));
  view.camX = mx - wx * BASE * view.zoom;
  view.camY = my - wy * BASE * view.zoom;
}

function MapPane() {
  const ref = useRef<HTMLCanvasElement>(null);
  const seed = useGame((s) => s.world?.seed ?? 0);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    view.canvas = canvas;
    const world = useGame.getState().world;
    if (world) frameWorld(canvas, world);
    const el = canvas;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      zoom(e.deltaY > 0 ? 0.92 : 1.08);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [seed]);

  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);

  return (
    <div className="relative min-h-[42dvh] min-w-0 flex-1">
      <canvas
        ref={ref}
        className="h-full w-full touch-none"
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, y: e.clientY, cx: view.camX, cy: view.camY, moved: false };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const canvas = ref.current;
          const world = useGame.getState().world;
          if (!canvas || !world) return;
          const rect = canvas.getBoundingClientRect();
          if (!drag.current) return;
          const dx = e.clientX - drag.current.x;
          const dy = e.clientY - drag.current.y;
          if (Math.hypot(dx, dy) > 5) drag.current.moved = true;
          view.camX = drag.current.cx + dx;
          view.camY = drag.current.cy + dy;
          if (drag.current.moved && useGame.getState().follow) {
            view.follow = false;
            useGame.setState({ follow: false });
          }
          const hit = hitTest(world, e.clientX - rect.left, e.clientY - rect.top);
          view.hoverId = hit.personId;
        }}
        onPointerUp={(e) => {
          const canvas = ref.current;
          const world = useGame.getState().world;
          const moved = drag.current?.moved;
          drag.current = null;
          if (!canvas || !world || moved) return;
          const rect = canvas.getBoundingClientRect();
          const hit = hitTest(world, e.clientX - rect.left, e.clientY - rect.top);
          if (hit.personId) useGame.getState().selectPerson(hit.personId);
          else if (hit.inside) useGame.getState().selectTile(hit.x, hit.y);
        }}
        onPointerLeave={() => {
          view.hoverId = null;
        }}
      />
      <p className="pointer-events-none absolute left-3 top-3 max-w-xs text-xs text-muted">
        拖动地图，点一个人。种子 {useGame.getState().world?.seedLabel}
      </p>
    </div>
  );
}

function PlacePanel({ world }: { world: World }) {
  const tilePos = useGame((s) => s.selectedTile);
  const revision = useGame((s) => s.revision);
  void revision;
  if (!tilePos) {
    return (
      <div className="flex flex-col gap-4 pt-2">
        <p className="text-sm leading-relaxed text-muted">点一块地，或点一个居民。地图上的浅色石头是已经死去的人。</p>
        <Section title="眼下">
          <p className="text-sm leading-relaxed">{seasonLine(world)}</p>
        </Section>
        <Section title="已经出现的办法">
          <TechList world={world} />
        </Section>
        <Section title="聚落">
          {world.settlements.length === 0 ? (
            <p className="text-sm text-muted">还没有。棚屋和人留在同一处之后，名字才会出现。</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {world.settlements.map((s) => (
                <li key={s.id} className="text-sm">
                  {s.name}
                  <span className="text-muted"> · 第 {s.year} 年</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    );
  }
  const tile = world.tiles[tilePos.y * MAP_W + tilePos.x];
  if (!tile) return null;
  const here = world.people.filter((p) => p.alive && p.x === tilePos.x && p.y === tilePos.y);
  return (
    <div className="flex flex-col gap-4 pt-2">
      <h2 className="text-lg">
        {tile.terrain === "water" && tile.ford ? "浅滩" : TERRAIN[tile.terrain]}
      </h2>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <Stat k="植物" v={Math.round(tile.plants)} />
        <Stat k="木头" v={Math.round(tile.wood)} />
        <Stat k="石块" v={Math.round(tile.stone)} />
        <Stat k="水分" v={Math.round(tile.moisture * 100)} />
        <Stat k="田" v={tile.farm > 0 ? Math.round(tile.farm) : "无"} />
        <Stat k="遮蔽" v={tile.shelter === 2 ? "屋" : tile.shelter === 1 ? "棚" : "无"} />
        <Stat k="存粮" v={tile.cache} />
      </dl>
      <Section title="站在这里的人">
        {here.length === 0 ? (
          <p className="text-sm text-muted">此刻没有人。</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {here.map((p) => (
              <li key={p.id}>
                <button type="button" className="text-sm text-fg underline-offset-4 hover:underline" onClick={() => useGame.getState().selectPerson(p.id)}>
                  {p.name}
                </button>
                <span className="text-sm text-muted"> · {p.goal}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

function PersonPanel({ world, id }: { world: World; id: string | null }) {
  const revision = useGame((s) => s.revision);
  void revision;
  const p = world.people.find((o) => o.id === id) ?? null;
  const archived = !p ? world.archive.find((o) => o.id === id) : null;
  if (!p && archived) {
    return (
      <div className="flex flex-col gap-3 pt-2">
        <h2 className="text-lg">{archived.name}</h2>
        <p className="text-sm text-muted">
          已死于{archived.cause}，{archived.age} 岁。第 {archived.birthYear} 年至第 {archived.deathYear} 年。
        </p>
        <Memories items={archived.memories.map((m) => m.text)} />
      </div>
    );
  }
  if (!p) return <p className="pt-2 text-sm text-muted">还没有选中的人。在地图上点一个居民。</p>;
  return (
    <div className="flex flex-col gap-4 pt-2">
      <div>
        <h2 className="text-lg">
          {p.name}
          {p.isPlayer ? <span className="ml-2 text-sm text-muted">此生</span> : null}
        </h2>
        <p className="text-sm text-muted">
          {p.sex === "f" ? "女" : "男"} · {Math.floor(p.age)} 岁 · {p.goal}
          {p.pregnantDays !== undefined ? " · 有孕" : ""}
        </p>
      </div>
      <p className="text-sm leading-relaxed">{innerVoice(world, p)}</p>
      <div className="flex flex-col gap-3">
        <Meter label="饱腹" value={100 - p.hunger} low={p.hunger > 75} />
        <Meter label="体力" value={p.energy} low={p.energy < 20} />
        <Meter label="体温" value={p.warmth} low={p.warmth < 25} />
        <Meter label="健康" value={p.health} low={p.health < 30} />
      </div>
      <Section title="性情">
        <div className="flex flex-col gap-3">
          <Meter label="好奇" value={p.curiosity} />
          <Meter label="谨慎" value={p.caution} />
          <Meter label="温和" value={p.kindness} />
          <Meter label="合群" value={p.sociability} />
          <Meter label="手巧" value={p.craft} />
        </div>
      </Section>
      <Section title="明白的事">
        <Knows know={p.know} />
      </Section>
      <Section title="随身">
        <p className="text-sm text-muted">
          食物 {p.food} · 木头 {p.wood} · 石 {p.stone} · 种子 {p.seeds}
        </p>
      </Section>
      <Section title="家人">
        <Family world={world} p={p} />
      </Section>
      <Section title="关系">
        <Bonds world={world} id={p.id} />
      </Section>
      <Section title="记得的事">
        <Memories items={p.memories.map((m) => m.text)} />
      </Section>
    </div>
  );
}

function PeoplePanel({ world }: { world: World }) {
  const revision = useGame((s) => s.revision);
  void revision;
  const people = world.people.slice().sort((a, b) => b.age - a.age);
  return (
    <ul className="flex flex-col gap-1 pt-2">
      {people.map((p) => (
        <li key={p.id}>
          <button
            type="button"
            className="flex w-full min-h-11 items-center justify-between gap-3 rounded-md px-2 text-left hover:bg-subtle"
            onClick={() => useGame.getState().selectPerson(p.id)}
          >
            <span className="text-sm">
              {p.name}
              <span className="text-muted"> · {Math.floor(p.age)} 岁</span>
            </span>
            <span className="truncate text-xs text-faint">{p.goal}</span>
          </button>
        </li>
      ))}
      {people.length === 0 && <li className="text-sm text-muted">这片土地上暂时没有活着的人。</li>}
    </ul>
  );
}

function HistoryPanel({
  world,
  onlyBig,
  setOnlyBig,
}: {
  world: World;
  onlyBig: boolean;
  setOnlyBig: (v: boolean) => void;
}) {
  const revision = useGame((s) => s.revision);
  void revision;
  const items = world.chronicle.filter((e) => (onlyBig ? e.important : true)).slice(-80).reverse();
  return (
    <div className="flex flex-col gap-3 pt-2">
      <button type="button" className="btn" onClick={() => setOnlyBig(!onlyBig)}>
        {onlyBig ? "大事" : "全部记录"}
      </button>
      <TechList world={world} />
      <ul className="flex flex-col gap-3">
        {items.map((e) => (
          <li key={e.id} className="border-b border-border pb-3">
            <p className="text-xs text-faint tabular-nums">第 {e.year} 年</p>
            <p className="text-sm leading-relaxed">{e.text}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function LifePanel({ world }: { world: World }) {
  const revision = useGame((s) => s.revision);
  void revision;
  const player = world.people.find((p) => p.isPlayer && p.alive);
  const waiting = world.awaitingBirth;
  const pregnant = world.people.filter((p) => p.pregnantDays !== undefined);
  if (!player) {
    return (
      <div className="flex flex-col gap-4 pt-2">
        <p className="text-sm leading-relaxed text-muted">
          你还在世界外面。降临不是选职业，而是成为下一次出生的那个孩子。父母、住处和时代都已经在世界里，不能挑。
        </p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => useGame.getState().setAwaiting(!waiting)}
        >
          {waiting ? "取消等待" : "在下一场出生时降临"}
        </button>
        {waiting && (
          <p className="text-sm leading-relaxed">
            {pregnant.length
              ? `${pregnant.map((p) => `${p.name}（已 ${p.pregnantDays ?? 0} 日）`).join("、")}。生产之后，你就是那个孩子。`
              : "还没有人怀孕。把时间调到「纪年」或「十年」，关系够了才会有孩子。"}
          </p>
        )}
        {world.archive.some((a) => a.isPlayer) && (
          <Section title="上一世">
            <ul className="flex flex-col gap-2">
              {world.archive
                .filter((a) => a.isPlayer)
                .map((a) => (
                  <li key={a.id} className="text-sm">
                    {a.name}，{a.age} 岁，死于{a.cause}
                  </li>
                ))}
            </ul>
          </Section>
        )}
      </div>
    );
  }
  const stage = lifeStage(player.age);
  return (
    <div className="flex flex-col gap-4 pt-2">
      <div>
        <p className="text-xs text-faint">{stage}</p>
        <h2 className="text-lg">{player.name}</h2>
        <p className="text-sm text-muted">{Math.floor(player.age)} 岁 · {player.goal}</p>
      </div>
      <p className="text-sm leading-relaxed">{lifeBlurb(world, player)}</p>
      <p className="text-xs leading-relaxed text-faint">
        地图仍然全部可见。那是留给观察的窗口，不是这个孩子真的看见了整个世界。
      </p>
      <Family world={world} p={player} />
      {player.age >= 12 && (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-faint">往后更偏向</p>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["forage", "找吃的"],
                ["farm", "种地"],
                ["build", "建造"],
                ["bond", "与人相处"],
                ["explore", "远行"],
                ["quiet", "安稳"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className="btn"
                data-active={player.intent === id}
                onClick={() => {
                  player.intent = id;
                  player.task = null;
                  useGame.setState({ revision: useGame.getState().revision + 1 });
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
      {world.pendingChoice && <p className="text-sm">这一季有一个需要你停下来的选择。</p>}
    </div>
  );
}

function lifeStage(age: number) {
  if (age < 3) return "婴幼儿";
  if (age < 6) return "幼年";
  if (age < 12) return "童年";
  if (age < 18) return "少年";
  if (age < 50) return "成年";
  return "老年";
}

function lifeBlurb(world: World, p: Person) {
  if (p.age < 3) {
    const parent = personById(world, p.motherId) ?? personById(world, p.fatherId);
    return parent
      ? `你几乎只是在感觉。${parent.name}在附近。你还不能决定去哪里。`
      : "你几乎只是在感觉光和温度。身边暂时没有父母。";
  }
  return innerVoice(world, p);
}

function seasonLine(world: World) {
  const s = dateLabel(world.day).season;
  if (s === "春") return "植物恢复得很快。种子如果埋对了地方，这个季节最容易看见结果。";
  if (s === "夏") return "白天长。水边能让人缓一缓，田也还在长。";
  if (s === "秋") return "能吃的东西开始少。谨慎的人会去捡木头。";
  return "没有遮蔽的人体温会一直往下掉。屋子和棚是夜里的差别。";
}

function TechList({ world }: { world: World }) {
  if (!world.techs.length) return <p className="text-sm text-muted">还没有被证实的办法。</p>;
  return (
    <ul className="flex flex-col gap-2">
      {world.techs.map((t) => {
        const who = personById(world, t.byId)?.name ?? world.archive.find((a) => a.id === t.byId)?.name ?? "某人";
        const n = world.people.filter((p) => p.know[t.key]).length;
        return (
          <li key={t.key} className="text-sm leading-relaxed">
            {TECH_NAME[t.key]}
            <span className="text-muted">
              {" "}
              · {t.innate ? "一开始就有人知道" : `${who}在第 ${t.year} 年弄明白`} · 现在 {n} 人会
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Knows({ know }: { know: Record<KnowKey, boolean> }) {
  const keys = (Object.keys(know) as KnowKey[]).filter((k) => know[k]);
  if (!keys.length) return <p className="text-sm text-muted">还没有被世界证实的本事。</p>;
  return (
    <ul className="flex flex-col gap-1">
      {keys.map((k) => (
        <li key={k} className="text-sm">
          {TECH_NAME[k]}
        </li>
      ))}
    </ul>
  );
}

function Family({ world, p }: { world: World; p: Person }) {
  const mother = nameOf(world, p.motherId);
  const father = nameOf(world, p.fatherId);
  const partner = nameOf(world, p.partnerId);
  const kids = [...world.people, ...world.archive].filter((o) => o.motherId === p.id || o.fatherId === p.id);
  return (
    <p className="text-sm leading-relaxed text-muted">
      {mother ? `母 ${mother}` : "母亲未记下"}
      {father ? ` · 父 ${father}` : ""}
      {partner ? ` · 一起生活的人 ${partner}` : ""}
      {kids.length ? ` · 子女 ${kids.map((k) => k.name).join("、")}` : ""}
    </p>
  );
}

function Bonds({ world, id }: { world: World; id: string }) {
  const rows: Array<{ id: string; name: string; trust: number }> = [];
  for (const [key, trust] of Object.entries(world.bonds)) {
    const [a, b] = key.split("|");
    if (a !== id && b !== id) continue;
    const other = a === id ? b : a;
    if (!other) continue;
    const name = nameOf(world, other);
    if (!name) continue;
    rows.push({ id: other, name, trust });
  }
  rows.sort((a, b) => b.trust - a.trust);
  if (!rows.length) return <p className="text-sm text-muted">还没有记下的关系。</p>;
  return (
    <ul className="flex flex-col gap-1">
      {rows.slice(0, 5).map((r) => (
        <li key={r.id}>
          <button type="button" className="text-sm" onClick={() => useGame.getState().selectPerson(r.id)}>
            {r.name}
            <span className="text-muted"> · {r.trust > 40 ? "信任" : r.trust < 0 ? "嫌隙" : "认识"} {r.trust}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Memories({ items }: { items: string[] }) {
  if (!items.length) return <p className="text-sm text-muted">还没有留下句子。</p>;
  return (
    <ul className="flex flex-col gap-2">
      {items.map((text, i) => (
        <li key={i} className="text-sm leading-relaxed">
          {text}
        </li>
      ))}
    </ul>
  );
}

function nameOf(world: World, id?: string) {
  if (!id) return undefined;
  return personById(world, id)?.name ?? world.archive.find((a) => a.id === id)?.name;
}

function Meter({ label, value, low }: { label: string; value: number; low?: boolean }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between text-xs text-muted">
        <span>{label}</span>
        <span className="tabular-nums">{Math.round(v)}</span>
      </div>
      <div className={low ? "meter is-low" : "meter"}>
        <span style={{ width: `${v}%` }} />
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-xs text-faint">{title}</h3>
      {children}
    </section>
  );
}

function Stat({ k, v }: { k: string; v: string | number }) {
  return (
    <div className="rounded-md bg-subtle px-3 py-2">
      <dt className="text-xs text-faint">{k}</dt>
      <dd className="text-sm tabular-nums">{v}</dd>
    </div>
  );
}
