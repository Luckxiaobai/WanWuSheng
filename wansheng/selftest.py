# -*- coding: utf-8 -*-
"""验收测试：把设计文档 12.1「原型测试建议」的六条变成可重复运行的自动检查。

文档 12.1 原文六条：
  1. 测试同一人物连续运行多天，目标与行动是否合理衔接。
  2. 测试 AI 声称拥有物品时，世界系统是否会要求实际制造或获得过程。
  3. 测试一个人物向另一个人物传递知识时，信息是否只通过实际交流进入对方认知。
  4. 测试人物死亡后，个人记忆、世界遗留物和历史事件是否按不同规则处理。
  5. 测试快进与历史跳跃后，人口、资源、年龄和重要事件是否保持合理。
  6. 测试本地模型或在线 API 失败时，世界是否能安全等待、重试或继续进行非 AI 模拟。

两点说明（阶段一边界）：
  - 第 5 条的「历史跳跃」属于文档第 11 章的阶段四。阶段一以「连续长时间推进」+
    「存档往返一致」+「读档后继续推进与不存档完全一致」作为等价的可验证目标。
  - 第 6 条的「等待 / 重试 / 备用模型」在阶段一实现为 fallback 脑，见 sim.Simulation。
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Callable, Optional

import numpy as np

from .actions import start_action, validate
from .actions_social import Talk, Teach
from .ai import (
    ClaimingBrain, FailingBrain, Intent, LLMBrain, PersonView, ScriptedBrain, build_view,
)
from .config import WorldConfig
from .model import BODY_MAX, CONCEPTS, Memory
from .persist import load_world, save_world
from .sim import YEAR_PER_TICK, Simulation
from .world import World, create_world


@dataclass
class CheckResult:
    key: str
    name: str
    ok: bool
    detail: str


# =====================================================================
# 共用工具
# =====================================================================

def _far_tile(world: World, away_from: tuple[int, int], min_dist: int = 15):
    """找一块离某人足够远的可通行地块。"""
    for y in range(world.cfg.height):
        for x in range(world.cfg.width):
            if world.terrain.passable(x, y) and \
                    max(abs(x - away_from[0]), abs(y - away_from[1])) >= min_dist:
                return (x, y)
    return None


def check_provenance(world: World) -> list[str]:
    """全局不变量：每条知识都必须有可追溯的来源（文档 3.2 知识来源记录）。"""
    problems: list[str] = []
    for p in world.people.values():
        for key, entry in p.knowledge.items():
            if not entry.source:
                problems.append(f"{p.name} 的「{key}」没有来源记录")
            elif entry.source.startswith("taught_by:"):
                try:
                    tid = int(entry.source.split(":", 1)[1])
                except ValueError:
                    problems.append(f"{p.name} 的「{key}」来源格式错误：{entry.source}")
                    continue
                if tid not in world.people:
                    problems.append(f"{p.name} 的「{key}」来源指向不存在的人 {tid}")
            elif entry.source not in ("innate", "experiment", "observed"):
                problems.append(f"{p.name} 的「{key}」出现了未知来源：{entry.source}")
    return problems


# =====================================================================
# 第 1 条：目标与行动的连续性
# =====================================================================

def check_goal_continuity(seed: int = 101) -> CheckResult:
    cfg = WorldConfig(seed=seed, width=40, height=40, people=12)
    world = create_world(cfg)
    sim = Simulation(world, {"default": ScriptedBrain(width=cfg.width)})
    focus_pid = sorted(world.people)[0]
    p = world.people[focus_pid]

    goal_kinds: set[str] = set()
    sim.run_days(10)
    if p.goal:
        goal_kinds.add(p.goal.kind)

    started = world.stats["actions_started"]
    rejected = world.stats["actions_rejected"]
    ok = (
        p.alive
        and p.goal is not None
        and started >= 5
        and p.ai_calls >= 3
        and sim.model_failures == 0
        and started >= rejected
    )
    detail = (f"{p.name}：存活={p.alive}，当前目标「{p.goal.text if p.goal else '无'}」，"
              f"行动开始 {started} 次，被验证器拒绝 {rejected} 次，AI 调用 {p.ai_calls} 次，"
              f"结算异常 {sim.model_failures} 次；"
              f"10 天内世界共出现 {len(world.events)} 条事件")
    return CheckResult("continuity", "同一人物连续多天的目标与行动衔接", ok, detail)


# =====================================================================
# 第 2 条：AI 声称拥有物品不能改写世界
# =====================================================================

def check_claims_cannot_change_world(seed: int = 202) -> CheckResult:
    """同一 seed、同一决策逻辑，唯一差别是其中一批人不断宣称已造好石斧。

    如果宣称能影响世界，两个世界必然分岔；事件、物品、人物、随机源
    任何一处不同都会改变指纹。指纹完全相同，就是「宣称不改变世界状态」的机器证明。
    """
    cfg = WorldConfig(seed=seed, width=32, height=32, people=10)

    w_plain = create_world(cfg)
    s_plain = Simulation(w_plain, {"default": ScriptedBrain(width=cfg.width)})
    s_plain.run_days(6)

    w_claim = create_world(cfg)
    s_claim = Simulation(w_claim, {"default": ClaimingBrain(width=cfg.width)})
    s_claim.run_days(6)

    same = w_plain.fingerprint() == w_claim.fingerprint()
    claims = w_claim.stats["claims_made"]
    unverified = w_claim.stats["claims_rejected"]
    axes_plain = sum(it.qty for it in w_plain.items.values() if it.kind == "stone_axe")
    axes_claim = sum(it.qty for it in w_claim.items.values() if it.kind == "stone_axe")
    liar_axes = max(
        (w_claim.count_held(w_claim.people[pid], "stone_axe") for pid in w_claim.people),
        default=0)

    ok = same and claims > 0 and axes_plain == axes_claim
    detail = (f"两个世界各推进 6 天：宣称 {claims} 条（其中 {unverified} 条无法被世界状态证实）；"
              f"世界指纹{'完全一致' if same else '发生分岔'}；"
              f"石斧数量无宣称 {axes_plain} / 有宣称 {axes_claim}；"
              f"宣称者身上石斧最多 {liar_axes} 件")
    return CheckResult("claims", "AI 声称拥有物品必须经过实际制造过程", ok, detail)


# =====================================================================
# 第 3 条：知识只通过实际交流进入认知
# =====================================================================

def check_knowledge_paths(seed: int = 303) -> CheckResult:
    cfg = WorldConfig(seed=seed, width=40, height=40, people=6)
    world = create_world(cfg)
    sim = Simulation(world, {})          # 不挂 AI，隔离机制本身
    ids = sorted(world.people)
    a, b = world.people[ids[0]], world.people[ids[1]]

    far = _far_tile(world, a.pos)
    if far is None:
        return CheckResult("knowledge", "知识只通过实际交流进入认知", False, "地图太小，找不到足够远的位置")
    b.pos = far

    # a 通过亲手试错掌握了「锐利边缘」
    world.add_knowledge(a, "concept:sharp_edge", source="experiment")

    # (1) 相隔太远时，传授必须被验证器拒绝
    far_ok, far_verdict = start_action(world, a, Teach(target=b.pid, key="concept:sharp_edge"))
    far_rejected = (not far_ok)

    # (2) 仅仅交谈（没有传授）不会让知识过去
    b.pos = a.pos
    start_action(world, a, Talk(target=b.pid, text="今天天气不错"))
    sim.run(4)
    talk_leaked = b.knows("concept:sharp_edge")

    # (3) 正式的传授可以传递，并留下来源记录。教学本身有失败概率，允许重试。
    attempts = 0
    while not b.knows("concept:sharp_edge") and attempts < 25:
        attempts += 1
        a.hunger = a.thirst = b.hunger = b.thirst = 0.0   # 隔离环境里不让生理状态干扰
        start_action(world, a, Teach(target=b.pid, key="concept:sharp_edge"))
        sim.run(3)
    learned = b.knows("concept:sharp_edge")
    source = b.knowledge["concept:sharp_edge"].source if learned else ""

    # (4) 全局不变量：任何人的任何知识都有来源
    problems = check_provenance(world)

    ok = far_rejected and (not talk_leaked) and learned and \
        source == f"taught_by:{a.pid}" and not problems
    detail = (f"距离过远时传授被拒={far_rejected}（{far_verdict.reason}）；"
              f"只交谈不传授是否泄漏={talk_leaked}；"
              f"正式传授 {attempts} 次后学会={learned}，来源记录={source or '无'}；"
              f"知识来源不变量问题 {len(problems)} 项")
    return CheckResult("knowledge", "知识只能通过实际交流或亲身经历进入认知", ok, detail)


# =====================================================================
# 第 4 条：死亡后的分层处理
# =====================================================================

def check_death_layering(seed: int = 404) -> CheckResult:
    cfg = WorldConfig(seed=seed, width=30, height=30, people=4)
    world = create_world(cfg)
    sim = Simulation(world, {})
    ids = sorted(world.people)
    victim, friend, second = world.people[ids[0]], world.people[ids[1]], world.people[ids[2]]

    for p in (friend, second):
        far = _far_tile(world, victim.pos)
        if far:
            p.pos = far

    # --- 场景 A：世上没有人记得他，也没有他留下的物品 ---
    victim.push_memory(Memory(tick=0, kind="action", text="我今天在河边捡到一块好石头",
                              importance=0.6))
    had_memories = len(victim.memories)
    # 一件由**别人**制造、放在死者身边的遗留物，用来验证记忆清除不影响物品
    relic = world.spawn_item("sharp_stone", pos=victim.pos, created_by=friend.pid)
    victim.health = 0.0
    sim.tick()

    a_cleared = len(victim.memories) == 0
    a_relic_kept = relic.iid in world.items
    a_event_kept = any(e.kind == "death" and victim.pid in e.actors for e in world.events)
    a_dead = not victim.alive

    # --- 场景 A2：别人的记忆里只是**字面上**出现了相似字样，并非记挂他 ---
    # 这是回归用例。原型曾用「姓名子串」判断是否有人记得他，
    # 于是「我在石头的原缝里找到一个果子」会被误判为「有人记得石头」。
    # 姓名只有两个汉字，误命中概率不低，而且会让记忆清理永远不触发。
    # 注意：这里刻意**不**给任何记忆加 tags={"about": ghost.pid}，
    # 因为那才是"真的记得他"，属于场景 B 的情形。
    ghost = world.people[ids[3]]
    ghost.push_memory(Memory(tick=world.tick, kind="action",
                             text="我把石头翻过来，原缝里有条虫", importance=0.5))
    friend.push_memory(Memory(tick=world.tick, kind="action",
                              text=f"{ghost.name}石{ghost.name[1]}堆边上捡的那块石头不错",
                              importance=0.3))
    before_ghost = len(ghost.memories)
    ghost.health = 0.0
    sim.tick()
    a2_cleared = len(ghost.memories) == 0
    a2_had = before_ghost

    # --- 场景 B：有人真的记得他（用结构化标签表达「记得谁」） ---
    second.push_memory(Memory(tick=world.tick, kind="action", text="我记得那天的风", importance=0.5))
    friend.push_memory(Memory(tick=world.tick, kind="social",
                              text=f"我还记得{second.name}教过我怎么看云", importance=0.9,
                              tags={"about": second.pid}))
    second.health = 0.0
    sim.tick()

    b_kept = len(second.memories) > 0
    b_event_kept = any(e.kind == "death" and second.pid in e.actors for e in world.events)

    ok = (a_dead and a_cleared and a_relic_kept and a_event_kept
          and a2_cleared and b_kept and b_event_kept)
    detail = (f"场景A 无人记得：死亡={a_dead}，个人记忆被清除={a_cleared}"
              f"（原有 {had_memories} 条），世界遗留物保留={a_relic_kept}，"
              f"客观历史保留={a_event_kept}；"
              f"场景A2 别人记忆里出现相似字样但并非记挂他：记忆被清除={a2_cleared}"
              f"（原有 {a2_had} 条）；"
              f"场景B 有人记得：个人记忆保留={b_kept}，客观历史保留={b_event_kept}")
    return CheckResult("death", "死亡后个人记忆 / 遗留物 / 历史事件按不同规则处理", ok, detail)


# =====================================================================
# 第 5 条：长时间推进后世界仍然自洽（含确定性与存档往返）
# =====================================================================

def check_long_run(seed: int = 505) -> CheckResult:
    cfg = WorldConfig(seed=seed, width=40, height=40, people=20)
    days = 20

    world = create_world(cfg)
    ages0 = {pid: p.age_years for pid, p in world.people.items()}
    sim = Simulation(world, {"default": ScriptedBrain(width=cfg.width)})
    sim.run_days(days)

    problems: list[str] = []
    if not world.living():
        problems.append("人口归零")

    for p in world.people.values():
        x, y = p.pos
        if not (0 <= x < cfg.width and 0 <= y < cfg.height):
            problems.append(f"{p.name} 位置越界 {p.pos}")
        for field in ("hunger", "thirst", "fatigue", "health"):
            v = getattr(p, field)
            if v != v or v < -1e-6 or v > BODY_MAX + 1e-6:
                problems.append(f"{p.name} 的 {field} 越界：{v}")
        if p.alive:
            expected = ages0[p.pid] + days * cfg.ticks_per_day * YEAR_PER_TICK
            if abs(p.age_years - expected) > 1e-9:
                problems.append(f"{p.name} 年龄推进异常：{p.age_years} vs {expected}")

    for kind, arr in world.terrain.resource.items():
        if (arr < -1e-6).any():
            problems.append(f"资源 {kind} 出现负值")
        if (arr > world.terrain.capacity[kind] + 1e-3).any():
            problems.append(f"资源 {kind} 超过容量上限")

    for it in world.items.values():
        if it.holder is not None and it.holder not in world.people:
            problems.append(f"物品 {it.iid} 的持有者不存在")
        if it.holder is None and it.pos is None:
            problems.append(f"物品 {it.iid} 既无人持有也不在世界中")
        if it.pos is not None and not world.terrain.in_bounds(*it.pos):
            problems.append(f"物品 {it.iid} 位置越界")
    if not any(e.importance >= 0.5 for e in world.events):
        problems.append("重要事件全部丢失")
    problems.extend(check_provenance(world))

    # --- 确定性：同 seed 重跑必须完全一致 ---
    world2 = create_world(cfg)
    sim2 = Simulation(world2, {"default": ScriptedBrain(width=cfg.width)})
    sim2.run_days(days)
    deterministic = world.fingerprint() == world2.fingerprint()

    # --- 存档往返 ---
    from . import RUNS_DIR
    path = save_world(world, RUNS_DIR / "_selftest_roundtrip.save.zip")
    restored = load_world(path)
    roundtrip = restored.fingerprint() == world.fingerprint()

    # --- 分歧检测：读档后继续推进，必须与不读档继续推进逐位一致 ---
    sim_a = Simulation(world, {"default": ScriptedBrain(width=cfg.width)})
    sim_b = Simulation(restored, {"default": ScriptedBrain(width=cfg.width)})
    sim_a.run_days(2)
    sim_b.run_days(2)
    no_divergence = world.fingerprint() == restored.fingerprint()

    ok = (not problems) and deterministic and roundtrip and no_divergence
    detail = (f"{days} 天 / {cfg.people} 人：存活 {len(world.living())}，死亡 {len(world.dead())}，"
              f"物品 {len(world.items)}，事件 {len(world.events)}；"
              f"不变量问题 {len(problems)} 项"
              + (f"（{problems[:3]}）" if problems else "") + "；"
              f"同 seed 重跑一致={deterministic}；存档往返一致={roundtrip}；"
              f"读档续跑无分岔={no_divergence}")
    return CheckResult("longrun", "长时间推进后人口 / 资源 / 年龄 / 事件仍然自洽", ok, detail)


# =====================================================================
# 第 6 条：模型失败时世界不停摆
# =====================================================================

def check_model_failure(seed: int = 606) -> CheckResult:
    cfg = WorldConfig(seed=seed, width=30, height=30, people=8)
    world = create_world(cfg)
    standby = ScriptedBrain(width=cfg.width)
    brains = {"default": standby, "broken": FailingBrain()}
    sim = Simulation(world, brains, fallback=standby)

    half = 0
    for i, pid in enumerate(sorted(world.people)):
        if i % 2:
            world.people[pid].model_id = "broken"
            half += 1
    broken_pids = [pid for pid in world.people if world.people[pid].model_id == "broken"]

    sim.run_days(3)

    failures = sim.model_failures
    fallbacks = sum(1 for e in world.events if e.kind == "ai_fallback")
    ticks_ok = world.tick == 3 * cfg.ticks_per_day
    started = world.stats["actions_started"]
    broken_acted = sum(world.people[pid].ai_calls for pid in broken_pids)

    # LLMBrain 在适配器报错时必须返回一个「没做决定」的 Intent，而不是把异常抛给世界
    class BadAdapter:
        def complete(self, system: str, user: str, timeout: float = 20.0) -> str:
            raise OSError("网络不可用（模拟）")

    llm = LLMBrain(BadAdapter())
    first = world.living()[0]
    intent = llm.decide(build_view(world, first))
    llm_ok = (isinstance(intent, Intent) and intent.action is None and llm.failures > 0)

    ok = (failures > 0 and ticks_ok and started > 0 and fallbacks > 0
          and broken_acted > 0 and llm_ok and len(world.living()) > 0)
    detail = (f"{half} 人的模型固定故障，推进 3 天：故障记录 {failures} 次，"
              f"切换到备用模型 {fallbacks} 次，故障人物的决策轮次 {broken_acted}；"
              f"世界时钟推进正确={ticks_ok}，行动仍在发生 {started} 次，"
              f"存活 {len(world.living())}；"
              f"LLMBrain 遇错返回空意图而不抛异常={llm_ok}")
    return CheckResult("modelfail", "模型服务失败时世界安全等待或切换备用模型", ok, detail)


# =====================================================================
# 汇总
# =====================================================================

CHECKS: list[Callable[[], CheckResult]] = [
    check_goal_continuity,
    check_claims_cannot_change_world,
    check_knowledge_paths,
    check_death_layering,
    check_long_run,
    check_model_failure,
]


def run_all(seed: Optional[int] = None) -> list[CheckResult]:
    """逐条运行。任何一条自身出错都不应该让整份验收报告消失。"""
    results = []
    for i, fn in enumerate(CHECKS, start=1):
        s = seed + i * 37 if seed is not None else None
        try:
            results.append(fn() if s is None else fn(s))
        except Exception as exc:  # noqa: BLE001
            import traceback
            results.append(CheckResult(
                key=fn.__name__, name=fn.__doc__ or fn.__name__, ok=False,
                detail=f"检查自身抛出异常：{type(exc).__name__}: {exc}"
                       f"　（{traceback.format_exc().splitlines()[-3].strip()}）",
            ))
    return results


def format_results(results: list[CheckResult]) -> str:
    lines = []
    for i, r in enumerate(results, start=1):
        mark = "PASS" if r.ok else "FAIL"
        lines.append(f"[{mark}] 第 {i} 条 · {r.name}")
        lines.append(f"        {r.detail}")
    passed = sum(1 for r in results if r.ok)
    lines.append(f"\n合计 {passed}/{len(results)} 条通过")
    return "\n".join(lines)