# -*- coding: utf-8 -*-
"""社会行动：交谈、传授。

对应设计文档：
- 2 章「人物交流：允许自由交流、隐瞒、撒谎和欺骗；其他人物只能通过实际途径获取信息。」
- 6.2「人物可以通过观察、对话、模仿、教学、实验、书籍或其他真实途径获得知识。
  知识传播需要有实际路径。」

本模块是「宣称不等于事实」的第二道防线：
交谈里说的任何话都只会变成听者的**信念**（Belief），永远不改变物品归属、
不改变世界状态、也不自动变成知识。知识只能由 Teach 这类有明确路径的行动转移。
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

from .actions import Action, Outcome, Verdict, register
from .actions_basic import chebyshev
from .model import CLAIM_TEXT_LIMIT, CONCEPTS, Belief, Person, Relationship
from .world import World, memory_of

# 听者能自己判断真假的距离：看得见就能识破（文档 3.2「只能通过实际途径获取信息」）
WITNESS_RANGE = 4


def _find_item_by_kind(world: World, person: Person, kind: str):
    for it in world.held_items(person):
        if it.kind == kind:
            return it
    return None


def _update_relationship(world: World, person: Person, other: Person,
                         familiar_delta: float = 0.0, trust_delta: float = 0.0,
                         coop: bool = False) -> None:
    """集中管理关系更新。所有关系变化都走这里，确保数值不越界、不重复结算。"""
    rel = person.relationships.get(other.pid)
    if rel is None:
        # 第一次有效互动，创建关系记录
        rel = Relationship(
            familiar=0.1,
            trust=0.5,
            first_met_tick=world.tick,
            last_interact_tick=world.tick,
        )
        person.relationships[other.pid] = rel
    else:
        rel.familiar = min(1.0, max(0.0, rel.familiar + familiar_delta))
        rel.trust = min(1.0, max(0.0, rel.trust + trust_delta))
        rel.last_interact_tick = world.tick
    if coop:
        rel.coop_count += 1

    # 信任度够高时，自动成为伴侣（抄自参考实现）
    if rel.trust > 0.85 and person.partner_id is None and other.partner_id is None:
        # 年龄要合适
        if 18 <= person.age_years < 50 and 18 <= other.age_years < 50:
            person.partner_id = other.pid
            other.partner_id = person.pid
            world.add_event("bond", f"{person.name} 与 {other.name} 决定一起生活",
                            actors=[person.pid, other.pid], pos=person.pos, importance=0.8)
            from .world import memory_of
            memory_of(world, person, "social", f"我和{other.name}决定一起生活", importance=0.7,
                      tags={"about": other.pid})
            memory_of(world, other, "social", f"我和{person.name}决定一起生活", importance=0.7,
                      tags={"about": person.pid})


@register
@dataclass
class Talk(Action):
    """与另一个人交谈。

    text 是自由表达，会进入对方记忆；assertions 是结构化断言，
    会被记成信念。两者都不会改变世界状态 —— 这是文档 5.1 硬性约束的直接体现。
    """
    NAME = "talk"
    LABEL = "交谈"

    target: int = 0
    text: str = ""
    assertions: list[dict] = field(default_factory=list)

    def describe(self) -> str:
        other = f"#{self.target}"
        return f"与 {other} 交谈"

    def check(self, world: World, person: Person) -> Verdict:
        other = world.people.get(self.target)
        if other is None or not other.alive:
            return Verdict.deny("对方不在了", ["target_alive"])
        if other.pid == person.pid:
            return Verdict.deny("不能和自己交谈", ["target_other"])
        d = chebyshev(person.pos, other.pos)
        if d > 2:
            return Verdict.deny(f"距离 {d} 格，说不上话", ["distance"])
        if person.health < 10:
            return Verdict.deny("身体太虚弱，说不出话", ["health"])
        return Verdict.accept()

    def duration(self, world: World, person: Person) -> int:
        return 1

    def complete(self, world: World, person: Person) -> Outcome:
        other = world.people[self.target]
        log: list[str] = []

        if self.text:
            memory_of(world, person, "social", f"我对{other.name}说：{self.text}",
                      importance=0.3, tags={"about": other.pid})
            memory_of(world, other, "social", f"{person.name}对我说：{self.text}",
                      importance=0.35, tags={"from": person.pid, "about": person.pid})

        # ---- 断言 → 信念。这里绝不触碰世界状态。 ----
        for a in self.assertions:
            if not isinstance(a, dict):
                continue
            kind = str(a.get("kind", "statement"))
            statement = str(a.get("text", kind))[:CLAIM_TEXT_LIMIT]
            about = a.get("about_pid")
            confidence = 0.6

            if kind == "has_item":
                item_kind = str(a.get("item", ""))
                actually_has = _find_item_by_kind(world, person, item_kind) is not None
                if actually_has:
                    confidence = 0.9
                    log.append(f"断言「持有{item_kind}」属实")
                else:
                    confidence = 0.45
                    log.append(f"断言「持有{item_kind}」没有任何世界状态支持")
                # 无论断言真假，听者都不会因此获得任何物品。
            elif kind == "did_action":
                confidence = 0.5
                log.append("断言「做过某事」无法被世界状态证实，仅记为信念")

            key = f"{other.pid}:{person.pid}:{kind}:{a.get('item', a.get('text', ''))}"
            other.beliefs[key] = Belief(
                statement=statement,
                about_pid=about if about is not None else person.pid,
                source_pid=person.pid,
                tick=world.tick,
                confidence=confidence,
                verified=None,
            )

        world.add_event("talk", f"{person.name} 与 {other.name} 交谈", actors=[person.pid, other.pid],
                        pos=person.pos, importance=0.1)
        for pid in (person.pid, other.pid):
            p = world.people[pid]
            p.traits["sociable"] = min(1.0, p.traits.get("sociable", 0.0) + 0.003)
        # 更新关系：交谈增加熟悉度
        _update_relationship(world, person, other, familiar_delta=0.05)
        _update_relationship(world, other, person, familiar_delta=0.05)
        return Outcome(True, f"{person.name} 与 {other.name} 交谈", log=log)


@register
@dataclass
class Teach(Action):
    """把一项自己掌握的知识教给别人。

    文档 6.2：知识传播需要有实际路径。这里路径就是「两个人碰面 + 一次成功的教学」。
    教学失败时对方不会获得知识，因此技术不会自动传播给所有人。
    """
    NAME = "teach"
    LABEL = "传授"

    target: int = 0
    key: str = ""

    def describe(self) -> str:
        c = CONCEPTS.get(self.key)
        label = c.label if c else self.key
        return f"向 #{self.target} 传授「{label}」"

    def check(self, world: World, person: Person) -> Verdict:
        other = world.people.get(self.target)
        if other is None or not other.alive:
            return Verdict.deny("对方不在了", ["target_alive"])
        if not person.knows(self.key):
            return Verdict.deny(f"{person.name} 自己也不掌握「{self.key}」", ["self_knows"])
        if chebyshev(person.pos, other.pos) > 2:
            return Verdict.deny("离得太远，说不清楚", ["distance"])
        # 注意：这里**不**检查对方是否已经会了。
        # 因为「对方会不会」这件事说话人事先并不知道（文档 3.2：人物只能通过实际途径
        # 获取信息）。把这条写进验证器会变成全知，所以改为在交谈过程中发现，
        # 并把结果记进说话人的 social_map，供他下次决策时使用。
        return Verdict.accept()

    def duration(self, world: World, person: Person) -> int:
        return 2

    def complete(self, world: World, person: Person) -> Outcome:
        other = world.people[self.target]
        c = CONCEPTS.get(self.key)
        label = c.label if c else self.key

        def note_already_known() -> None:
            known = person.social_map.setdefault(other.pid, [])
            if self.key not in known:
                known.append(self.key)

        # 情况一：对方早就懂了。这不是失败，说话人获得了一条关于对方的信息。
        if other.knows(self.key):
            note_already_known()
            memory_of(world, person, "social",
                      f"我本想教{other.name}「{label}」，聊起来才发现他早就懂了", importance=0.3)
            return Outcome(True, f"{other.name} 其实早就掌握了「{label}」",
                           log=["这次传授没有带来新知识"])

        # 传授成功率取决于表达与对方悟性；失败则知识没有传播出去。
        teacher = float(person.traits.get("sociable", 0.0))
        chance = min(0.9, 0.45 + 0.3 * teacher)
        if not world.rng.stream(f"teach/{self.key}").chance(chance):
            memory_of(world, person, "social", f"我想教{other.name}「{label}」，但他没听明白",
                      importance=0.3)
            memory_of(world, other, "social", f"{person.name} 想教我「{label}」，我没听懂",
                      importance=0.3)
            return Outcome(False, f"{other.name} 没有学会「{label}」", partial=True,
                           log=[f"传播成功率 {chance:.0%}"])

        world.add_knowledge(other, self.key, source=f"taught_by:{person.pid}")
        note_already_known()
        world.add_event("knowledge_spread", f"{person.name} 把「{label}」教给了{other.name}",
                        actors=[person.pid, other.pid], pos=person.pos, importance=0.6)
        memory_of(world, person, "social", f"我把「{label}」教给了{other.name}", importance=0.55)
        memory_of(world, other, "social", f"{person.name} 教会了我「{label}」", importance=0.7,
                  tags={"learned": self.key})
        # 更新关系：成功传授增加双方信任度（教的人觉得对方好学，学的人觉得对方可靠）
        _update_relationship(world, person, other, familiar_delta=0.05, trust_delta=0.05, coop=True)
        _update_relationship(world, other, person, familiar_delta=0.05, trust_delta=0.10, coop=True)
        return Outcome(True, f"{other.name} 学会了「{label}」", log=[f"传播成功率 {chance:.0%}"])