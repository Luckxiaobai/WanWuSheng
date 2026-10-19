import { useState } from "react";
import {
  INTENT_OPTIONS,
  KNOWLEDGE,
  KNOWLEDGE_ORDER,
  TRAIT_LABELS,
  ageLabel,
  ageYears,
  dateParts,
  findAgent,
  glance,
  living,
  roleOf,
  seasonBlurb,
  stageCopy,
  weatherName,
} from "@/game/format";
import { scoreActs, topBonds } from "@/game/simulate";
import { useGame, type Tab } from "@/game/store";
import type { Act, ChronicleKind } from "@/game/types";

const HISTORY_FILTERS: { id: "all" | ChronicleKind; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "discovery", label: "发现" },
  { id: "life", label: "生命" },
  { id: "settlement", label: "聚落" },
  { id: "bond", label: "关系" },
  { id: "crisis", label: "天时" },
  { id: "world", label: "开端" },
];

export function SidePanel() {
  const tab = useGame((s) => s.tab);
  const setTab = useGame((s) => s.setTab);
  const desktopTab: Tab = tab === "map" ? "scene" : tab;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface md:w-[22rem] md:flex-none md:border-l md:border-line xl:w-96">
      <div className="hidden gap-1 overflow-x-auto border-b border-line p-2 md:flex">
        <TabButton id="scene" current={desktopTab} onClick={setTab}>
          此刻
        </TabButton>
        <TabButton id="person" current={desktopTab} onClick={setTab}>
          人物
        </TabButton>
        <TabButton id="history" current={desktopTab} onClick={setTab}>
          史记
        </TabButton>
        <TabButton id="world" current={desktopTab} onClick={setTab}>
          世界
        </TabButton>
        <TabButton id="life" current={desktopTab} onClick={setTab}>
          一生
        </TabButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {desktopTab === "scene" && <Scene />}
        {desktopTab === "person" && <Person />}
        {desktopTab === "history" && <History />}
        {desktopTab === "world" && <WorldPane />}
        {desktopTab === "life" && <Life />}
      </div>
    </div>
  );
}

function TabButton({
  id,
  current,
  onClick,
  children,
}: {
  id: Tab;
  current: Tab;
  onClick: (tab: Tab) => void;
  children: string;
}) {
  const on = id === current;
  return (
    <button
      type="button"
      onClick={() => onClick(id)}
      className={`min-h-11 shrink-0 rounded-lg px-3 text-sm ${on ? "bg-fg text-ink" : "text-muted"}`}
    >
      {children}
    </button>
  );
}

function Scene() {
  const world = useGame((s) => s.world);
  const selectedId = useGame((s) => s.selectedId);
  const select = useGame((s) => s.select);
  const setTab = useGame((s) => s.setTab);
  if (!world) return null;
  const people = living(world);
  const notes = [...world.notices].reverse().slice(0, 8);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="font-display text-lg">{world.settlement ? world.settlement.name : "还没有名字的土地"}</p>
        <p className="mt-1 text-sm text-muted">{seasonBlurb(dateParts(world.day).season, world.weather)}</p>
        <button type="button" className="mt-2 min-h-11 text-sm text-accent" onClick={() => setTab("world")}>
          看整片土地
        </button>
      </div>
      <ul className="flex flex-col gap-2">
        {people.map((agent) => {
          const on = agent.id === selectedId;
          return (
            <li key={agent.id}>
              <button
                type="button"
                onClick={() => select(agent.id, true)}
                className={`w-full rounded-lg border px-3 py-2 text-left ${on ? "border-accent bg-raised" : "border-line bg-bg"}`}
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="font-medium">
                    {agent.name}
                    {agent.isPlayer ? " · 你" : ""}
                  </span>
                  <span className="text-xs text-muted">
                    {roleOf(agent, world.day)} · {ageLabel(agent, world.day)}
                  </span>
                </span>
                <span className="mt-1 block text-sm text-muted">{agent.lastText}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div>
        <h2 className="text-xs tracking-wide text-muted">刚发生的事</h2>
        {notes.length === 0 ? (
          <p className="mt-2 text-sm text-muted">他们还在试第一天。饥饿会逼出行动。</p>
        ) : (
          <ul className="mt-2 flex flex-col gap-2">
            {notes.map((n, i) => (
              <li key={`${n.day}-${i}`} className="text-sm">
                <span className="text-muted">{dateParts(n.day).label}</span>
                <span className="mt-0.5 block">{n.text}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Person() {
  const world = useGame((s) => s.world);
  const selectedId = useGame((s) => s.selectedId);
  if (!world) return null;
  const agent = findAgent(world, selectedId) ?? living(world)[0];
  if (!agent) return <p className="text-sm text-muted">这个世界上暂时没有人。</p>;
  const bonds = topBonds(world, agent).slice(0, 5);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="font-display text-2xl">{agent.name}</h2>
        <p className="text-sm text-muted">
          {roleOf(agent, world.day)} · {ageLabel(agent, world.day)}
          {agent.alive ? "" : ` · 死于${agent.deathCause ?? "未知"}`}
          {agent.isPlayer ? " · 这一世是你" : ""}
        </p>
        <p className="mt-2 text-sm">{agent.goal}</p>
        <p className="mt-1 text-sm text-muted">{agent.lastText}</p>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Meter label="饥饿" value={agent.hunger} warn />
        <Meter label="体力" value={agent.energy} />
        <Meter label="健康" value={agent.health} />
      </div>
      <div className="grid grid-cols-4 gap-2 text-center text-xs">
        <Pocket label="食物" value={agent.food} />
        <Pocket label="种子" value={agent.seeds} />
        <Pocket label="树枝" value={agent.wood} />
        <Pocket label="石块" value={agent.stone} />
      </div>
      <div>
        <h3 className="text-xs text-muted">性格不是剧本，只是倾向</h3>
        <div className="mt-2 flex flex-col gap-2">
          {TRAIT_LABELS.map((t) => (
            <Meter key={t.key} label={t.label} value={Math.round(agent.traits[t.key] * 100)} />
          ))}
        </div>
      </div>
      <div>
        <h3 className="text-xs text-muted">会的事</h3>
        {agent.knowledge.length === 0 ? (
          <p className="mt-1 text-sm">还没有可以传给别人的知识。</p>
        ) : (
          <ul className="mt-2 flex flex-wrap gap-2">
            {agent.knowledge.map((k) => (
              <li key={k} className="rounded-full bg-raised px-2 py-1 text-xs">
                {KNOWLEDGE[k].name}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <h3 className="text-xs text-muted">记得的人</h3>
        {bonds.length === 0 ? (
          <p className="mt-1 text-sm text-muted">还没有谁被记住。</p>
        ) : (
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {bonds.map((b) => (
              <li key={b.b.id}>
                {b.b.name}
                <span className="text-muted"> · {bondWord(b.n)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <h3 className="text-xs text-muted">记忆</h3>
        <ul className="mt-2 flex flex-col gap-2">
          {[...agent.memories].reverse().map((m, i) => (
            <li key={`${m.day}-${i}`} className="rounded-lg bg-fg px-3 py-2 text-sm text-ink">
              {m.text}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function History() {
  const world = useGame((s) => s.world);
  const [filter, setFilter] = useState<(typeof HISTORY_FILTERS)[number]["id"]>("all");
  const [sub, setSub] = useState<"years" | "craft" | "bonds">("years");
  if (!world) return null;
  const events = [...world.chronicle].reverse().filter((e) => filter === "all" || e.kind === filter);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2">
        <Mini on={sub === "years"} onClick={() => setSub("years")}>
          年表
        </Mini>
        <Mini on={sub === "craft"} onClick={() => setSub("craft")}>
          技艺
        </Mini>
        <Mini on={sub === "bonds"} onClick={() => setSub("bonds")}>
          关系
        </Mini>
      </div>
      {sub === "craft" && <Craft />}
      {sub === "bonds" && <Bonds />}
      {sub === "years" && (
        <>
          <div className="flex flex-wrap gap-1">
            {HISTORY_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`min-h-11 rounded-full px-3 text-xs ${filter === f.id ? "bg-accent text-ink" : "bg-raised text-muted"}`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <ul className="flex flex-col gap-3">
            {events.map((e) => (
              <li key={e.id} className="border-t border-line pt-3">
                <p className="text-xs text-muted">{dateParts(e.day).label}</p>
                <p className="font-display text-lg">{e.title}</p>
                <p className="text-sm text-muted">{e.detail}</p>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Craft() {
  const world = useGame((s) => s.world);
  if (!world) return null;
  return (
    <ul className="flex flex-col gap-3">
      {KNOWLEDGE_ORDER.map((id) => {
        const first = world.firsts[id];
        const who = first ? findAgent(world, first.agentId) : undefined;
        const holders = world.agents.filter((a) => a.alive && a.knowledge.includes(id));
        return (
          <li key={id} className="rounded-lg border border-line px-3 py-2">
            <p className="font-medium">{KNOWLEDGE[id].name}</p>
            <p className="text-sm text-muted">{KNOWLEDGE[id].blurb}</p>
            <p className="mt-1 text-xs text-muted">
              {first && who
                ? `${who.name}在${dateParts(first.day).label}首先确认。现有 ${holders.length} 人会。`
                : "还没有人真正确认。"}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

function Bonds() {
  const world = useGame((s) => s.world);
  const select = useGame((s) => s.select);
  if (!world) return null;
  const rows = topBonds(world);
  if (!rows.length) return <p className="text-sm text-muted">人还没来得及彼此记住。</p>;
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((r) => (
        <li key={`${r.a.id}-${r.b.id}`}>
          <button type="button" className="w-full rounded-lg bg-bg px-3 py-2 text-left text-sm" onClick={() => select(r.a.id, true)}>
            {r.a.name} 与 {r.b.name}
            <span className="mt-0.5 block text-muted">{bondWord(r.n)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function WorldPane() {
  const world = useGame((s) => s.world);
  const step = useGame((s) => s.step);
  const setTab = useGame((s) => s.setTab);
  const newWorld = useGame((s) => s.newWorld);
  const [seedText, setSeedText] = useState("");
  const [ask, setAsk] = useState(false);
  if (!world) return null;
  const g = glance(world);
  const date = dateParts(world.day);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="font-display text-xl">{world.settlement?.name ?? "尚无聚落"}</p>
        <p className="text-sm text-muted">
          {date.label} · {weatherName(world.weather)}
        </p>
        <p className="mt-2 text-sm">{seasonBlurb(date.season, world.weather)}</p>
      <button type="button" className="min-h-11 self-start text-sm text-muted md:hidden" onClick={() => setTab("scene")}>
        回到此刻
      </button>
      </div>
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <Stat k="在世" v={`${g.pop}`} />
        <Stat k="已故" v={`${g.dead}`} />
        <Stat k="屋子" v={`${g.huts}`} />
        <Stat k="田" v={`${g.farms}`} />
        <Stat k="储藏处" v={`${g.stores}`} />
        <Stat k="存粮" v={`${g.stored + g.carried}`} />
        <Stat k="野植" v={`${g.plants}`} />
        <Stat k="已确认技艺" v={`${g.known} / 5`} />
      </dl>
      {world.yearMarks.length > 0 && (
        <div>
          <h3 className="text-xs text-muted">走过的年</h3>
          <ul className="mt-2 flex flex-col gap-1 text-sm">
            {world.yearMarks.slice(-8).map((m) => (
              <li key={m.year} className="flex justify-between gap-2 text-muted">
                <span>第 {m.year} 年终</span>
                <span>
                  {m.pop} 人 · 屋 {m.huts} · 田 {m.farms}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="min-h-11 rounded-lg bg-raised px-3 text-sm" onClick={() => step(90)}>
          过一季
        </button>
        <button type="button" className="min-h-11 rounded-lg bg-raised px-3 text-sm" onClick={() => step(360)}>
          过一年
        </button>
      </div>
      <div className="rounded-lg border border-line p-3">
        <p className="text-sm">新的世界会换一块土地和八个新的人。这一份记忆只留在这台设备上，重开会覆盖它。</p>
        <label className="mt-3 block text-xs text-muted" htmlFor="seed">
          世界种子，可留空
        </label>
        <input
          id="seed"
          inputMode="numeric"
          value={seedText}
          onChange={(e) => setSeedText(e.target.value.replace(/[^\d]/g, "").slice(0, 9))}
          className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg"
          placeholder="例如 328"
        />
        {ask ? (
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              className="min-h-11 flex-1 rounded-lg bg-accent px-3 text-sm text-ink"
              onClick={() => {
                const seed = seedText ? Number(seedText) : Math.floor(Math.random() * 900000) + 1;
                newWorld(seed);
                setAsk(false);
              }}
            >
              确认重开
            </button>
            <button type="button" className="min-h-11 rounded-lg px-3 text-sm text-muted" onClick={() => setAsk(false)}>
              留下
            </button>
          </div>
        ) : (
          <button type="button" className="mt-3 min-h-11 rounded-lg border border-line px-3 text-sm" onClick={() => setAsk(true)}>
            重开世界
          </button>
        )}
      </div>
    </div>
  );
}

function Life() {
  const world = useGame((s) => s.world);
  const waitBirth = useGame((s) => s.waitBirth);
  const cancelWait = useGame((s) => s.cancelWait);
  const enterInfant = useGame((s) => s.enterInfant);
  const backToWatching = useGame((s) => s.backToWatching);
  const setIntent = useGame((s) => s.setIntent);
  const queueAct = useGame((s) => s.queueAct);
  const choosing = useGame((s) => s.choosing);
  const setChoosing = useGame((s) => s.setChoosing);
  const step = useGame((s) => s.step);
  if (!world) return null;
  const player = findAgent(world, world.playerId);
  const infants = living(world).filter((a) => !a.isPlayer && ageYears(a, world.day) < 1);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="font-display text-xl">降临</h2>
        <p className="mt-1 text-sm text-muted">
          你不是这里的神。你只能从一次出生开始，用这个身体能做的事，过完一生。上一世不会自动变成这一世的记忆。
        </p>
      </div>

      {world.playerPhase === "waiting" && (
        <div className="rounded-lg bg-fg px-3 py-3 text-sm text-ink">
          你在等待降生。关系稳定、有屋子、吃的还够的时候，孩子才会来。
          <button type="button" className="mt-3 min-h-11 w-full rounded-lg bg-ink text-sm text-fg" onClick={cancelWait}>
            先继续注视
          </button>
        </div>
      )}

      {world.playerPhase === "living" && player && (
        <div className="flex flex-col gap-3">
          <p className="font-display text-lg">
            {player.name} · {ageLabel(player, world.day)}
          </p>
          <p className="text-sm">{player.alive ? stageCopy(player, world.day) : `这一世已经结束。${player.deathCause ?? ""}`}</p>
          {player.alive && ageYears(player, world.day) < 6 && (
            <p className="text-sm text-muted">现在你几乎只能感受。把时间往前推，周围的人会继续活，你也会长大。</p>
          )}
          {player.alive && ageYears(player, world.day) >= 6 && (
            <>
              <h3 className="text-xs text-muted">这一程你更想</h3>
              <div className="flex flex-col gap-2">
                {INTENT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setIntent(opt.id)}
                    className={`rounded-lg border px-3 py-2 text-left ${world.playerIntent === opt.id ? "border-accent bg-raised" : "border-line"}`}
                  >
                    <span className="block text-sm">{opt.label}</span>
                    <span className="block text-xs text-muted">{opt.detail}</span>
                  </button>
                ))}
              </div>
              <button type="button" className="min-h-11 rounded-lg bg-accent text-sm text-ink" onClick={() => setChoosing(!choosing)}>
                {choosing ? "收起" : "下一步由我来选"}
              </button>
              {choosing && (
                <ul className="flex flex-col gap-2">
                  {scoreActs(world, player).map((s) => (
                    <li key={s.act}>
                      <button
                        type="button"
                        className="w-full rounded-lg bg-bg px-3 py-2 text-left"
                        onClick={() => queueAct(s.act as Act)}
                      >
                        <span className="block text-sm">{s.label}</span>
                        <span className="block text-xs text-muted">{s.detail}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          {player.alive && (
            <div className="flex gap-2">
              <button type="button" className="min-h-11 flex-1 rounded-lg bg-raised text-sm" onClick={() => step(90)}>
                过一季
              </button>
              <button type="button" className="min-h-11 flex-1 rounded-lg bg-raised text-sm" onClick={() => step(360)}>
                过一年
              </button>
            </div>
          )}
          <ul className="flex flex-col gap-2">
            {[...world.lifeLog].reverse().slice(0, 8).map((line, i) => (
              <li key={`${line.day}-${i}`} className="rounded-lg bg-fg px-3 py-2 text-sm text-ink">
                {line.text}
              </li>
            ))}
          </ul>
        </div>
      )}

      {world.playerPhase !== "living" && (
        <>
          <button type="button" className="min-h-11 rounded-lg bg-accent text-sm text-ink" onClick={waitBirth}>
            等待下一次出生
          </button>
          {infants.length > 0 && (
            <div>
              <h3 className="text-xs text-muted">已经落地、未满一岁的孩子</h3>
              <ul className="mt-2 flex flex-col gap-2">
                {infants.map((baby) => {
                  const parents = baby.parentIds.map((id) => findAgent(world, id)?.name).filter(Boolean);
                  return (
                    <li key={baby.id}>
                      <button
                        type="button"
                        className="w-full rounded-lg border border-line px-3 py-2 text-left"
                        onClick={() => enterInfant(baby.id)}
                      >
                        <span className="block text-sm">成为{baby.name}</span>
                        <span className="block text-xs text-muted">
                          {parents.length ? `父母是${parents.join("与")}` : "身世未明"} · {ageLabel(baby, world.day)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {world.playerPhase === "ended" && (
            <button type="button" className="min-h-11 text-sm text-muted" onClick={backToWatching}>
              先做回注视者
            </button>
          )}
        </>
      )}

      {world.pastLives.length > 0 && (
        <div>
          <h3 className="text-xs text-muted">你过完的一生</h3>
          <ul className="mt-2 flex flex-col gap-2">
            {world.pastLives.map((life) => (
              <li key={`${life.name}-${life.deathDay}`} className="text-sm text-muted">
                {life.summary}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Meter({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <div>
      <div className="flex justify-between text-xs text-muted">
        <span>{label}</span>
        <span>{Math.round(value)}</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-bg">
        <div className={`h-full ${warn && value > 70 ? "bg-accent" : "bg-fg"}`} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      </div>
    </div>
  );
}

function Pocket({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-bg px-2 py-2">
      <div className="text-muted">{label}</div>
      <div className="text-sm text-fg">{Math.floor(value)}</div>
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-lg bg-bg px-3 py-2">
      <dt className="text-xs text-muted">{k}</dt>
      <dd className="text-lg">{v}</dd>
    </div>
  );
}

function Mini({ on, onClick, children }: { on: boolean; onClick: () => void; children: string }) {
  return (
    <button type="button" onClick={onClick} className={`min-h-11 flex-1 rounded-lg text-sm ${on ? "bg-fg text-ink" : "bg-raised text-muted"}`}>
      {children}
    </button>
  );
}

function bondWord(n: number) {
  if (n >= 70) return "彼此很深地信任";
  if (n >= 45) return "常常记着对方";
  if (n >= 20) return "认识，也还算亲近";
  if (n >= 8) return "打过照面";
  if (n < 0) return "之间有嫌隙";
  return "印象很淡";
}
