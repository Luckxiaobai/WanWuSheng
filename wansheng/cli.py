# -*- coding: utf-8 -*-
"""命令行入口：把世界跑起来，并把「怎么实现」直接打印出来。

用法示例：
    python -m wansheng demo                  # 完整演示（推荐先跑这个）
    python -m wansheng claims                # 只演示「宣称不能改写世界」
    python -m wansheng persist               # 只演示存档确定性与往返一致
    python -m wansheng selftest              # 只跑文档 12.1 的六条验收
    python -m wansheng trace --pid 3         # 追踪一个人物的行动闭环七步
    python -m wansheng run --days 60 --people 120
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

from . import RUNS_DIR, __version__
from .actions import known_actions
from .ai import ClaimingBrain, PlayerBrain, ScriptedBrain, build_llm_adapter
from .config import ENVIRONMENTS, WorldConfig
from .observe import (
    LEGEND, render_claims, render_events, render_inventions, render_items,
    render_knowledge, render_map, render_person, render_recipes, render_resources,
    render_stats, render_terrain_composition, render_trace,
)
from .persist import load_world, save_world
from .selftest import format_results, run_all
from .sim import Simulation
from .world import create_world

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")


class Report:
    """同时输出到控制台与报告文件。"""

    def __init__(self, path: Path | None = None):
        self.lines: list[str] = []
        self.path = path

    def __call__(self, text: str = "") -> None:
        print(text)
        self.lines.append(text)

    def rule(self, title: str = "") -> None:
        self("")
        self("=" * 72)
        if title:
            self(title)
            self("=" * 72)

    def save(self) -> Path | None:
        if self.path is None:
            return None
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text("\n".join(self.lines), encoding="utf-8")
        return self.path


def make_config(args) -> WorldConfig:
    return WorldConfig(
        width=args.width,
        height=args.height,
        seed=args.seed,
        people=args.people,
        environment=args.env,
    )


def make_sim(world, brain: str = "scripted", trace_pids=None, fallback: bool = False) -> Simulation:
    cfg = world.cfg
    if brain == "claiming":
        main = ClaimingBrain(width=cfg.width)
    else:
        main = ScriptedBrain(width=cfg.width)
    brains = {"default": main}
    return Simulation(world, brains, trace_pids=trace_pids,
                      fallback=ScriptedBrain(width=cfg.width) if fallback else None)


def make_player_sim(world, trace_pids=None, llm_adapter=None) -> Simulation:
    """构造一个「有玩家」的模拟器：玩家脑绑定到 model_id="player"，
    其余居民走脚本脑。玩家角色由 world.player_id 或 is_player 标记决定。"""
    cfg = world.cfg
    adapter = llm_adapter or build_llm_adapter()
    brains = {
        "default": ScriptedBrain(width=cfg.width),
        "player": PlayerBrain(adapter),
    }
    return Simulation(world, brains, trace_pids=trace_pids,
                      fallback=ScriptedBrain(width=cfg.width))


def mark_player(world, pid: int | None) -> int:
    """把某个人物标记为玩家，返回其 pid。pid 为 None 时选第一个活着的成年人。"""
    if pid is not None and pid in world.people:
        p = world.people[pid]
    else:
        p = world.living()[0] if world.living() else None
    if p is None:
        raise RuntimeError("世界里没有可扮演的人物")
    p.is_player = True
    p.model_id = "player"
    world.player_id = p.pid
    return p.pid


# =====================================================================
# demo
# =====================================================================

def cmd_demo(args) -> int:
    from datetime import datetime
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    out_dir = RUNS_DIR / f"demo_seed{args.seed}_{ts}"
    rep = Report(out_dir / "report.txt")

    rep("《万物生》· 阶段一最小可运行世界")
    rep(f"原型版本 {__version__}　地区：Python 3 核心逻辑层（引擎无关，可移植到 Godot）")
    rep("依据：万物生_游戏设计文档_V0.2.docx　第 11 章「阶段一：最小可运行世界」")
    rep(f"验收目标：世界状态稳定；行动结果可验证；保存后能正确恢复。")

    # ---------- 1. 世界创建 ----------
    cfg = make_config(args)
    world = create_world(cfg)
    rep.rule("1. 世界创建（文档 3.1 创建世界时的设置）")
    rep(f"种子 {cfg.seed}　环境类型 {cfg.environment}　地图 {cfg.width}×{cfg.height}　"
        f"初始人口 {cfg.people}")
    rep(f"地形构成：{render_terrain_composition(world)}")
    rep(f"资源总量：{render_resources(world)}")
    rep("")
    rep(f"地图（{LEGEND}）")
    rep(render_map(world))
    rep("")
    rep("初始文明状态检查：")
    rep(f"  世界中的人工物品数量：{len(world.items)}（文档 3.1 要求没有现成工具、房屋、农业、货币、文字或法律制度）")
    knowledge = sorted({k for p in world.living() for k in p.knowledge})
    rep(f"  全体初始知识：{'、'.join(knowledge)}")
    rep("  说明：这两项是生物本能级认知；所有工艺知识都必须通过试错或交流获得。")
    rep(f"  无人拥有目标：{all(p.goal is None for p in world.living())}")

    # ---------- 2. 推进 ----------
    rep.rule(f"2. 推进 {args.days} 天（{args.days * cfg.ticks_per_day} 个时间步）")
    # 默认追踪前 3 个人物的完整决策闭环，方便观察 AI 在想什么
    trace_pids = {p.pid for p in world.living()[:3]}
    sim = make_sim(world, trace_pids=trace_pids)
    for day in range(1, args.days + 1):
        sim.run_days(1)
        if day % max(1, args.days // 6) == 0 or day == args.days:
            s = sim.stats()
            rep(f"  第 {s['day']:>5.1f} 天　人口 {s['population']:>3}　死亡 {s['deaths']:>2}　"
                f"物品 {s['items']:>4}　事件 {s['events']:>5}　"
                f"AI 调用 {s['ai_calls']:>6}　行动 {s['actions_started']:>5}")

    # ---------- 3. 结果 ----------
    rep.rule("3. 世界现状")
    rep(render_stats(sim.stats()))
    rep("")
    rep("地图（@ 为人）")
    rep(render_map(world))
    rep("")
    rep("世界里出现过的东西：")
    rep("  " + render_items(world))
    rep("")
    rep("知识的出现与扩散（来源可追溯）：")
    rep(render_knowledge(world))
    rep("")
    rep("工艺掌握情况：")
    rep(render_recipes(world))
    rep("")
    rep("技术发明与首次制作（客观历史，不可被遗忘）：")
    rep(render_inventions(world))
    rep("")
    rep("最近的重要事件：")
    rep(render_events(world, n=15, min_importance=0.5))

    # ---------- 4. 宣称验证 ----------
    rep.rule("4. 关键验证：AI 宣称能不能改写世界（文档 5.1 硬性约束 / 12.1 第 2 条）")
    ccfg = WorldConfig(seed=args.claim_seed, width=24, height=24, people=6)
    plain = create_world(ccfg)
    plain_sim = Simulation(plain, {"default": ScriptedBrain(width=ccfg.width)})
    plain_sim.run_days(3)

    liar = create_world(ccfg)
    liar_sim = Simulation(liar, {"default": ClaimingBrain(width=ccfg.width)})
    liar_sim.run_days(3)

    rep(f"两个世界使用完全相同的种子 {ccfg.seed}、相同的地图与人口，"
        f"唯一差别是：其中一个世界里的人每回合都宣称自己已经造好了石斧。")
    rep("")
    rep("宣称记录（逐条与世界状态核对）：")
    rep(render_claims(liar, n=6))
    rep("")
    liars_axes = sum(liar.count_held(p, "stone_axe") for p in liar.living())
    plain_axes = sum(plain.count_held(p, "stone_axe") for p in plain.living())
    rep(f"  世界里真实存在的石斧：无宣称的世界 {plain_axes} 件，有宣称的世界 {liars_axes} 件")
    same = plain.fingerprint() == liar.fingerprint()
    rep(f"  两个世界的状态指纹：{'完全一致' if same else '不一致（说明宣称影响了世界！）'}")
    rep(f"    {plain.fingerprint()}")
    rep(f"    {liar.fingerprint()}")
    rep("")
    rep("  结论：宣称被记录下来并且被逐条核对，但它不产生任何物品、不改变任何状态。")
    rep("        想要石斧，只能真的去采石、找木棍、学会打制与绑扎，然后做出来。")

    # ---------- 5. 存档 ----------
    rep.rule("5. 存档与确定性（文档 10 章存档管理 / 12 章一致性要求）")
    save_path = save_world(world, out_dir / f"world_day{args.days}.save.zip")
    restored = load_world(save_path)
    rep(f"存档文件：{save_path.name}（{save_path.stat().st_size // 1024} KB）")
    rep(f"  存档时状态指纹　　{world.fingerprint()}")
    rep(f"  读回后状态指纹　　{restored.fingerprint()}")
    rep(f"  往返一致：{world.fingerprint() == restored.fingerprint()}")
    a = Simulation(world, {"default": ScriptedBrain(width=cfg.width)})
    b = Simulation(restored, {"default": ScriptedBrain(width=cfg.width)})
    a.run_days(3)
    b.run_days(3)
    rep(f"  两者各自再推进 3 天后指纹：{'仍然一致' if world.fingerprint() == restored.fingerprint() else '出现分岔'}")
    rep("  含义：读档继续运行与不读档一直运行，结果逐位相同。这是后续做时间跳跃的前提。")

    # ---------- 6. 验收 ----------
    rep.rule("6. 设计文档 12.1 原型测试建议 · 自动化验收")
    results = run_all(seed=args.selftest_seed)
    rep(format_results(results))

    # ---------- 产物 ----------
    (out_dir / "events.txt").parent.mkdir(parents=True, exist_ok=True)
    (out_dir / "events.txt").write_text(
        "\n".join(f"第 {e.tick} 时 [{e.kind}] {e.text}" for e in world.events), encoding="utf-8")
    (out_dir / "map.txt").write_text(render_map(world), encoding="utf-8")
    (out_dir / "claims.txt").write_text(render_claims(liar, n=1000), encoding="utf-8")
    # AI 决策追踪日志：记录前几个人物的完整行动闭环七步
    (out_dir / "trace.txt").write_text(render_trace(sim, limit=5000), encoding="utf-8")
    path = rep.save()

    print()
    print(f"运行产物目录：{out_dir}")
    for f in sorted(out_dir.iterdir()):
        print(f"  {f.name}")
    all_ok = all(r.ok for r in results)
    print()
    print("全部验收通过。" if all_ok else "有验收项未通过，详见上面的 FAIL 行。")
    return 0 if all_ok else 1


# =====================================================================
# run
# =====================================================================

def cmd_run(args) -> int:
    if args.load:
        world = load_world(args.load)
        print(f"已读取存档 {args.load}（第 {world.day:.1f} 天）")
    else:
        cfg = make_config(args)
        world = create_world(cfg)
        print(f"已创建世界：种子 {cfg.seed}，{cfg.width}×{cfg.height}，{cfg.people} 人")

    trace_pids = set(args.trace_pid) if args.trace_pid else None
    sim = make_sim(world, brain=args.brain, trace_pids=trace_pids)
    sim.run_days(args.days)

    print()
    print(render_stats(sim.stats()))
    print()
    print("地图：")
    print(render_map(world))
    print()
    print("知识分布：")
    print(render_knowledge(world))
    print()
    print("技术发明：")
    print(render_inventions(world))
    if args.trace_pid:
        print()
        print("行动闭环追踪：")
        print(render_trace(sim, limit=args.trace_limit))
    if args.save:
        p = save_world(world, args.save)
        print()
        print(f"已保存到 {p}")
    return 0


# =====================================================================
# play：玩家介入（LLM 驱动玩家角色）
# =====================================================================

def cmd_play(args) -> int:
    """玩家介入模式：用一个真实 LLM（或缺省本地 mock）驱动玩家角色游玩。

    每推进一天，打印玩家的状态与决策，玩家死后自动投胎成下一个新生儿。
    """
    from .ai import build_llm_adapter

    cfg = make_config(args)
    world = create_world(cfg)
    player_pid = mark_player(world, args.pid)
    player = world.people[player_pid]

    adapter = build_llm_adapter()
    adapter_kind = getattr(adapter, "name", type(adapter).__name__)

    trace_pids = {player_pid}
    sim = make_player_sim(world, trace_pids=trace_pids, llm_adapter=adapter)

    print("=" * 72)
    print(f"《万物生》· 玩家介入模式")
    print(f"种子 {cfg.seed}　地图 {cfg.width}×{cfg.height}　初始人口 {cfg.people}")
    print(f"玩家：{player.name}（#{player.pid}，{player.sex}，{player.age_years:.0f} 岁）")
    print(f"模型适配器：{adapter_kind}（设 WANSHENG_LLM_BASE_URL 与 WANSHENG_LLM_MODEL 换真实模型）")
    print("=" * 72)

    for day in range(1, args.days + 1):
        sim.run_days(1)

        cur = world.people.get(world.player_id)
        if cur is None or not cur.alive:
            # 玩家死了但还没投胎（可能这轮没有新生儿）
            print(f"\n[第 {world.day:.0f} 天] 玩家已死亡，等待投胎……")
        else:
            # 检查是否发生了投胎（player_id 变了）
            if cur.pid != player_pid:
                print(f"\n[第 {world.day:.0f} 天] 投胎：你成了 {cur.name}（#{cur.pid}）")
                player_pid = cur.pid
                sim.trace_pids = {player_pid}
            print(f"[第 {world.day:.0f} 天] {cur.name}："
                  f"饥饿{cur.hunger:.0f} 口渴{cur.thirst:.0f} 疲劳{cur.fatigue:.0f} "
                  f"健康{cur.health:.0f} 体温{cur.warmth:.0f}　位置{cur.pos}")

        if args.interval > 0 and day % args.interval == 0:
            s = sim.stats()
            print(f"  （人口 {s['population']}，死亡 {s['deaths']}，AI 调用 {s['ai_calls']}）")

    print()
    print(render_person(world, world.player_id))
    if args.save:
        save_world(world, args.save)
        print(f"\n已保存到 {args.save}")
    return 0


# =====================================================================
# claims / persist / selftest / trace
# =====================================================================

def cmd_claims(args) -> int:
    cfg = WorldConfig(seed=args.seed, width=24, height=24, people=8)
    plain = create_world(cfg)
    Simulation(plain, {"default": ScriptedBrain(width=cfg.width)}).run_days(args.days)
    liar = create_world(cfg)
    Simulation(liar, {"default": ClaimingBrain(width=cfg.width)}).run_days(args.days)

    print("演示：AI 宣称自己已经造好石斧，世界如何回应")
    print("=" * 72)
    print(render_claims(liar, n=12))
    print()
    print(f"世界中真实的石斧数量：无宣称 {sum(plain.count_held(p, 'stone_axe') for p in plain.living())}"
          f" / 有宣称 {sum(liar.count_held(p, 'stone_axe') for p in liar.living())}")
    print(f"状态指纹一致：{plain.fingerprint() == liar.fingerprint()}")
    print(f"  无宣称世界 {plain.fingerprint()}")
    print(f"  有宣称世界 {liar.fingerprint()}")
    print()
    print("宣称条目只存在于 world.claims 与统计里，世界的其它部分无从感知它们。")
    return 0


def cmd_persist(args) -> int:
    cfg = WorldConfig(seed=args.seed, width=32, height=32, people=15)
    world = create_world(cfg)
    sim = Simulation(world, {"default": ScriptedBrain(width=cfg.width)})
    sim.run_days(args.days)
    print(f"推进 {args.days} 天后指纹：{world.fingerprint()}")

    path = save_world(world, RUNS_DIR / "persist_demo.save.zip")
    back = load_world(path)
    print(f"存档 {path}（{path.stat().st_size // 1024} KB）")
    print(f"读回指纹：{back.fingerprint()}")
    print(f"往返一致：{world.fingerprint() == back.fingerprint()}")

    sa = Simulation(world, {"default": ScriptedBrain(width=cfg.width)})
    sb = Simulation(back, {"default": ScriptedBrain(width=cfg.width)})
    sa.run_days(2)
    sb.run_days(2)
    ok = world.fingerprint() == back.fingerprint()
    print(f"各自再推进 2 天：{'仍然一致' if ok else '出现分岔'}")
    print(f"  {world.fingerprint()}")
    print(f"  {back.fingerprint()}")
    return 0 if ok else 1


def cmd_selftest(args) -> int:
    print("设计文档 12.1「原型测试建议」自动化验收")
    print("=" * 72)
    results = run_all(seed=args.seed if args.seed is not None else None)
    print(format_results(results))
    return 0 if all(r.ok for r in results) else 1


def cmd_bench(args) -> int:
    """性能基准：目标规模下的推进速度、AI 调用压缩率与平衡指标。

    文档开篇即声明「具体模型、数值、物理规则和性能边界需要在原型阶段通过测试确定」，
    这个命令就是用于确定性能边界的那把尺子。
    """
    import time

    cfg = make_config(args)
    t0 = time.time()
    world = create_world(cfg)
    t_create = time.time() - t0

    sim = make_sim(world)
    ticks = args.days * cfg.ticks_per_day
    t0 = time.time()
    sim.run_days(args.days)
    t_run = time.time() - t0

    tiles = [len(p.known_tiles) for p in world.living()]
    naive = cfg.people * ticks
    calls = world.stats["ai_calls"]
    print(f"规模：{cfg.width}×{cfg.height}，{cfg.people} 人，{args.days} 天（{ticks} tick）")
    print(f"建世界 {t_create:.2f}s　推进 {t_run:.2f}s　"
          f"{t_run / max(1, ticks) * 1000:.1f} ms/tick")
    print(f"人口 {len(world.living())}　死亡 {len(world.dead())}　"
          f"物品 {len(world.items)}　事件 {len(world.events)}")
    print(f"人均已知地块 {(sum(tiles) / max(1, len(tiles))):.0f}（最多 {max(tiles) if tiles else 0}）")
    print(f"AI 调用 {calls} 次；若每人每 tick 都调用将是 {naive} 次，"
          f"压缩到 {calls / max(1, naive) * 100:.2f}%")
    print(f"行动 开始 {world.stats['actions_started']} / 被拒 {world.stats['actions_rejected']}")
    print()
    print("知识分布：")
    print(render_knowledge(world))
    print()
    print("技术发明与首次制作：")
    print(render_inventions(world))
    return 0


def cmd_trace(args) -> int:
    cfg = make_config(args)
    world = create_world(cfg)
    sim = make_sim(world, trace_pids={args.pid})
    if args.pid not in world.people:
        print(f"没有编号为 {args.pid} 的人物（现有 {sorted(world.people)}）")
        return 2
    print(f"追踪 {world.people[args.pid].name}（#{args.pid}）的行动闭环，共 {args.days} 天")
    print("七步：观察 → 思考 → 结构化 → 验证 → 执行 → 结算 → 反馈")
    print("=" * 72)
    sim.run_days(args.days)
    print(render_trace(sim, limit=args.limit))
    print()
    print(render_person(world, args.pid))
    return 0


# =====================================================================
# 入口
# =====================================================================

def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="python -m wansheng",
        description="《万物生》阶段一最小可运行世界（设计文档 V0.2 第 11 章）",
    )
    sub = p.add_subparsers(dest="cmd", required=True)

    def add_world_args(sp, people=60, days=30, width=64, height=64, seed=20261017):
        sp.add_argument("--seed", type=int, default=seed, help="世界种子（决定一切随机）")
        sp.add_argument("--people", type=int, default=people, help="初始人口（成年人）")
        sp.add_argument("--days", type=int, default=days, help="推进天数")
        sp.add_argument("--width", type=int, default=width)
        sp.add_argument("--height", type=int, default=height)
        sp.add_argument("--env", choices=sorted(ENVIRONMENTS), default="mixed",
                        help="环境类型：具体地形由游戏随机生成")
        return sp

    sp = sub.add_parser("demo", help="完整演示：建世界 → 推进 → 验证宣称 → 存档 → 验收")
    add_world_args(sp, people=60, days=30, width=64, height=64)
    sp.add_argument("--claim-seed", type=int, default=777, help="宣称验证所用世界的种子")
    sp.add_argument("--selftest-seed", type=int, default=None,
                    help="验收测试的基准种子（默认使用各检查内置种子）")
    sp.set_defaults(func=cmd_demo)

    sp = sub.add_parser("run", help="按参数跑一个世界")
    add_world_args(sp)
    sp.add_argument("--brain", choices=("scripted", "claiming"), default="scripted")
    sp.add_argument("--save", type=Path, default=None, help="跑完保存到该路径")
    sp.add_argument("--load", type=Path, default=None, help="从存档继续")
    sp.add_argument("--trace-pid", type=int, action="append", default=None,
                    help="追踪某个人物的行动闭环（可重复）")
    sp.add_argument("--trace-limit", type=int, default=80)
    sp.set_defaults(func=cmd_run)

    sp = sub.add_parser("play", help="玩家介入：LLM 驱动一个玩家角色游玩（死后投胎）")
    add_world_args(sp, people=40, days=30, width=48, height=48)
    sp.add_argument("--pid", type=int, default=None,
                    help="指定某个人物作为玩家（缺省选第一个成年人）")
    sp.add_argument("--interval", type=int, default=1,
                    help="每推进 N 天打印一次人口统计（0 表示不打印）")
    sp.add_argument("--save", type=Path, default=None, help="跑完保存到该路径")
    sp.set_defaults(func=cmd_play)

    sp = sub.add_parser("claims", help="演示「AI 宣称不能改写世界状态」")
    sp.add_argument("--seed", type=int, default=777)
    sp.add_argument("--days", type=int, default=3)
    sp.set_defaults(func=cmd_claims)

    sp = sub.add_parser("persist", help="演示存档往返一致与读档续跑无分岔")
    sp.add_argument("--seed", type=int, default=20261017)
    sp.add_argument("--days", type=int, default=10)
    sp.set_defaults(func=cmd_persist)

    sp = sub.add_parser("selftest", help="运行设计文档 12.1 的六条验收")
    sp.add_argument("--seed", type=int, default=None)
    sp.set_defaults(func=cmd_selftest)

    sp = sub.add_parser("trace", help="追踪一个人物的行动闭环七步")
    add_world_args(sp, people=20, days=2, width=40, height=40)
    sp.add_argument("--pid", type=int, required=True)
    sp.add_argument("--limit", type=int, default=80)
    sp.set_defaults(func=cmd_trace)

    sp = sub.add_parser("bench", help="性能基准：推进速度、AI 调用压缩率、技术演进")
    add_world_args(sp, people=60, days=30, width=64, height=64)
    sp.set_defaults(func=cmd_bench)

    sp = sub.add_parser("actions", help="列出已实现的通用行动类型")
    sp.set_defaults(func=cmd_actions)

    return p


def cmd_actions(args) -> int:
    print("已注册的通用行动类型（文档 5.2 建议先实现通用行动，由 AI 组合成计划）：")
    for name in known_actions():
        print(f"  {name}")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.func(args) or 0)


if __name__ == "__main__":
    raise SystemExit(main())