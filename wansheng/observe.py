# -*- coding: utf-8 -*-
"""观察界面：把世界状态呈现成人能读的文本。

对应设计文档：
- 8.3 观察界面与角色认知隔离：这里显示的是玩家视角的全局信息，
  它**不会**自动进入任何角色的记忆。角色能看到什么由 ai.PersonView 决定。
- 7.3 文明观测面板：把实际出现的现象归类显示。分类只是帮助玩家理解的观察工具，
  不是强制文明完成的目标，也不给文明贴先进或落后的标签。

地图一律使用单字节 ASCII 字符，保证等宽对齐（中日韩字符是双宽，会错位）。
"""
from __future__ import annotations

from typing import Optional

from .model import CONCEPTS, ITEM_DEFS, RECIPES
from .world import BIOME_LABEL, RESOURCE_LABEL, World

BIOME_CHAR = {
    "water": "~", "beach": ".", "grass": ",", "forest": "f",
    "hill": "n", "mountain": "^",
}
LEGEND = "~ 水域   . 滩地   , 草地   f 林地   n 丘陵   ^ 山地   @ 人"


def render_map(world: World, focus: Optional[tuple[int, int]] = None, radius: int = 22,
               overlay: Optional[str] = None, show_people: bool = True) -> str:
    t = world.terrain
    if focus is None:
        x0, x1 = 0, t.width - 1
        y0, y1 = 0, t.height - 1
    else:
        x0 = max(0, focus[0] - radius)
        x1 = min(t.width - 1, focus[0] + radius)
        y0 = max(0, focus[1] - radius)
        y1 = min(t.height - 1, focus[1] + radius)

    people_at: dict[tuple[int, int], int] = {}
    if show_people:
        for p in world.living():
            people_at[p.pos] = people_at.get(p.pos, 0) + 1

    lines = []
    header = "    " + "".join(str(x % 10) for x in range(x0, x1 + 1))
    lines.append(header)
    for y in range(y0, y1 + 1):
        row = []
        for x in range(x0, x1 + 1):
            if show_people and (x, y) in people_at:
                row.append("*" if people_at[(x, y)] > 1 else "@")
                continue
            if overlay and overlay in t.resource:
                cap = float(t.capacity[overlay][y, x])
                cur = float(t.resource[overlay][y, x])
                row.append("#" if (cap > 0 and cur >= cap * 0.65) else
                           ("+" if (cap > 0 and cur >= cap * 0.3) else
                            ("-" if cur > 0.6 else " ")))
                continue
            row.append(BIOME_CHAR.get(t.biome_at(x, y), "?"))
        lines.append(f"{y:3d} " + "".join(row))
    return "\n".join(lines)


def render_terrain_composition(world: World) -> str:
    t = world.terrain
    total = t.width * t.height
    parts = []
    for i, name in enumerate(BIOME_LABEL):
        import numpy as np
        n = int((t.biome == i).sum())
        if n:
            parts.append(f"{BIOME_LABEL[name]} {n * 100.0 / total:.1f}%")
    return "、".join(parts)


def render_resources(world: World) -> str:
    t = world.terrain
    parts = []
    for kind in ("water", "berry", "fiber", "wood", "stone", "game"):
        cap = float(t.capacity[kind].sum())
        cur = float(t.resource[kind].sum())
        pct = (cur / cap * 100.0) if cap > 0 else 0.0
        parts.append(f"{RESOURCE_LABEL[kind]} {cur:.0f}/{cap:.0f}({pct:.0f}%)")
    return "　".join(parts)


def render_stats(stats: dict) -> str:
    from .sim import season_name, year_of
    day = stats['day']
    season = season_name(day)
    year = year_of(day)
    lines = [
        f"第 {year} 年 {season}　第 {day:.1f} 天（tick {stats['tick']}）",
        f"人口 {stats['population']}　死亡 {stats['deaths']}　"
        f"物品 {stats['items']}　事件 {stats['events']}",
        f"平均 饥饿 {stats['avg_hunger']:.1f}　口渴 {stats['avg_thirst']:.1f}　"
        f"疲劳 {stats['avg_fatigue']:.1f}　健康 {stats['avg_health']:.1f}",
        f"AI 调用 {stats['ai_calls']} 次（跳过了 {stats['ai_skips']} 次轮询）　"
        f"行动 开始 {stats['actions_started']} / 被拒 {stats['actions_rejected']}",
        f"宣称 {stats['claims_made']} 条，其中无法被世界状态证实 {stats['claims_unverified']} 条",
    ]
    return "\n".join(lines)


def render_items(world: World) -> str:
    """按物品名汇总。

    注意新发明（kind="designed"）必须按**它自己的名字**汇总，否则它们会全部
    挤成一行「designed×2」，玩家看不到世界上真的多出了什么东西 ——
    而"世界上出现了原本不存在的东西"恰恰是这个游戏最想展示的结果。
    """
    by_name: dict[str, int] = {}
    for it in world.items.values():
        by_name[it.name] = by_name.get(it.name, 0) + it.qty
    if not by_name:
        return "（世界里还没有任何人工物品）"
    out = [f"{name}×{n}" for name, n in sorted(by_name.items(), key=lambda kv: -kv[1])]
    return "　".join(out)


def render_knowledge(world: World) -> str:
    counts: dict[str, int] = {}
    first: dict[str, tuple[int, str]] = {}
    for p in world.living():
        for key, entry in p.knowledge.items():
            counts[key] = counts.get(key, 0) + 1
            if key not in first or entry.tick < first[key][0]:
                first[key] = (entry.tick, p.name)
    lines = []
    for key in sorted(counts, key=lambda k: (-counts[k], k)):
        label = CONCEPTS[key].label if key in CONCEPTS else key
        origin = "天生" if key in ("concept:foraging", "concept:water_source") else \
            f"首次 {first[key][1]} 于第 {first[key][0] // world.cfg.ticks_per_day:.1f} 天"
        lines.append(f"  {label:<14} {counts[key]:>3} 人掌握　{origin}")
    return "\n".join(lines) if lines else "  （还没有任何工艺知识出现）"


def render_events(world: World, n: int = 25, min_importance: float = 0.0,
                  kinds: Optional[tuple[str, ...]] = None) -> str:
    evs = [e for e in world.events if e.importance >= min_importance]
    if kinds:
        evs = [e for e in evs if e.kind in kinds]
    evs = evs[-n:]
    if not evs:
        return "（没有记录到事件）"
    return "\n".join(
        f"  第 {e.tick // world.cfg.ticks_per_day:>5.1f} 天  {e.text}" for e in evs)


def render_claims(world: World, n: int = 10) -> str:
    if not world.claims:
        return "（没有任何宣称记录）"
    out = []
    for c in world.claims[-n:]:
        mark = "一致" if c["accepted"] else "无法证实"
        out.append(f"  第 {c['tick'] // world.cfg.ticks_per_day:>5.1f} 天  "
                   f"{world.people[c['pid']].name if c['pid'] in world.people else c['pid']}"
                   f" 宣称「{c['text']}」→ [{mark}] {c['reason']}")
    return "\n".join(out)


def render_person(world: World, pid: int) -> str:
    p = world.people.get(pid)
    if p is None:
        return f"（没有编号为 {pid} 的人）"
    status = "在世" if p.alive else f"已故（第 {p.death_tick // world.cfg.ticks_per_day:.1f} 天，{p.death_cause}）"
    player_tag = "　【玩家】" if p.is_player else ""
    lines = [
        f"{p.name}（#{p.pid}，{p.sex}，{p.age_years:.1f} 岁，{status}）{player_tag}",
        f"  位置 {p.pos}　饥饿 {p.hunger:.0f}　口渴 {p.thirst:.0f}　"
        f"疲劳 {p.fatigue:.0f}　健康 {p.health:.0f}",
        f"  目标 {p.goal.text if p.goal else '（无）'}"
        + (f"（自第 {p.goal.created_tick // world.cfg.ticks_per_day:.1f} 天）" if p.goal else ""),
        f"  模型 {p.model_id}　AI 调用 {p.ai_calls} 次",
    ]
    inv = world.held_items(p)
    lines.append("  随身：" + ("、".join(f"{it.name}×{it.qty}" for it in inv) if inv else "（空手）"))
    if p.knowledge:
        lines.append("  掌握的知识（含来源）：")
        for key, e in sorted(p.knowledge.items()):
            label = CONCEPTS[key].label if key in CONCEPTS else key
            lines.append(f"    {label:<16} 来源 {e.source}　第 {e.tick // world.cfg.ticks_per_day:.1f} 天")
    else:
        lines.append("  掌握的知识：（无）")
    if p.beliefs:
        lines.append("  听来的说法（未经证实的信念）：")
        for b in list(p.beliefs.values())[-5:]:
            src = world.people[b.source_pid].name if b.source_pid in world.people else "?"
            lines.append(f"    {src} 说「{b.statement}」　置信度 {b.confidence:.2f}")
    if p.memories:
        lines.append("  最近的记忆：")
        for m in p.memories[-6:]:
            lines.append(f"    第 {m.tick // world.cfg.ticks_per_day:>5.1f} 天 [{m.kind}] {m.text}")
    else:
        lines.append("  最近的记忆：（已被清除或从未形成）")
    return "\n".join(lines)


def render_inventions(world: World) -> str:
    evs = [e for e in world.events if e.kind in ("invention", "first_craft", "discovery")]
    if not evs:
        return "（世界里还没有出现新的技术）"
    return "\n".join(
        f"  第 {e.tick // world.cfg.ticks_per_day:>5.1f} 天  {e.text}" for e in evs)


def render_trace(sim, limit: int = 60) -> str:
    """打印行动闭环的七步。这是「怎么实现」最直观的证据。"""
    if not sim.trace_log:
        return "（没有追踪记录。请用 --trace-pid 指定要追踪的人物）"
    out = []
    for e in sim.trace_log[-limit:]:
        out.append(f"[第{e['tick']:>5}时] {e['step']:<5} {e['text']}")
    return "\n".join(out)


def render_recipes(world: World) -> str:
    lines = []
    for key, r in RECIPES.items():
        who = [p.name for p in world.living() if all(p.knows(c) for c in r.concepts)]
        state = f"{len(who)} 人可做" if who else "无人会做"
        need = "、".join(f"{ITEM_DEFS[k].name if k in ITEM_DEFS else k}×{v}" for k, v in r.inputs.items())
        lines.append(f"  {r.name:<10} 需 {need:<28} {state}")
    return "\n".join(lines)