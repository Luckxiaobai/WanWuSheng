# -*- coding: utf-8 -*-
"""通用行动：移动、观察、采集、进食、饮水、休息、拾取、放下、等待。

对应设计文档 5.2：「第一版不需要预先写出所有可能的剧情或每种工具的专属行为树。
可以先实现通用行动类型……AI 可以把这些基础行动组合成新计划。」
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Optional

from .actions import Action, Outcome, Verdict, register
from .model import BODY_MAX, ITEM_DEFS, Item, Memory, Person
from .nav import find_path_ex
from .world import (
    RESOURCE_KINDS, RESOURCE_LABEL, TRAVEL_SIGHT, World, memory_of, observe_surroundings,
)

# 移动速度：每 tick 走 2 格。1 tick = 1 游戏小时。
TILES_PER_TICK = 2
# 随身物品上限（暂用简单槽位制，后续可换成负重）
INVENTORY_LIMIT = 10

# 采集基础产出与耗时
GATHER_YIELD = {"berry": 6.0, "fiber": 5.0, "wood": 4.0, "stone": 4.0, "game": 3.0}
GATHER_WORK = {"berry": 2, "fiber": 2, "wood": 3, "stone": 3, "game": 5}

# 采集产出 → 物品类型
YIELD_ITEM = {"berry": "berry", "fiber": "fiber", "wood": "wood", "stone": "stone", "game": "meat"}

# 工具加成：资源 → (工具角色, 有工具的产出倍率, 无工具的产出倍率)
TOOL_BONUS = {
    "wood": ("chop", 2.0, 0.5),
    "fiber": ("cut", 1.6, 1.0),
    "game": ("pierce", 1.6, 0.0),   # 0 表示没有工具就完全无法进行
    "stone": (None, 1.0, 1.0),
    "berry": (None, 1.0, 1.0),
}


def chebyshev(a: tuple[int, int], b: tuple[int, int]) -> int:
    return max(abs(a[0] - b[0]), abs(a[1] - b[1]))


def inventory_is_full(person: Person) -> bool:
    return len(person.inventory) >= INVENTORY_LIMIT


def drop_least_valuable(world: World, person: Person,
                        protect: tuple[str, ...] = ("food",)) -> Optional[Item]:
    """背包满了的时候，扔掉最不值钱的东西，给更要紧的物品腾位置。

    为什么需要它：原型实测出现过「守着 11.5 份浆果饿死」的情况 ——
    人物的 10 个背包槽被工具和材料塞满，Gather.check 直接拒绝，
    而没有任何机制让他主动腾出空间。工具是永久占有，食物永远进不来，
    饥饿于是单调上涨直到死亡。实测所有种子都在 200 天内全灭，
    死因几乎全是饥饿，而地图上是 99% 满的浆果。

    腾挪规则（按价值从低到高扔）：
      1. 只有 1 件且是材料的，扔
      2. 一堆里数量最少的先扔
      3. 保护 category 在 protect 里的（默认保护食物）
    工具（tool_role 非空）最后才扔，因为它们决定能不能干活。
    """
    held = world.held_items(person)
    if not held:
        return None

    def keep_priority(item: Item) -> tuple:
        d = item.definition
        is_protected = d.category in protect
        is_tool = d.tool_role is not None
        # 越小越先扔：非保护 < 保护；非工具 < 工具
        return (is_protected, is_tool, item.qty)

    candidates = [it for it in held if it.definition.tool_role is None] or held
    victim = min(candidates, key=keep_priority)

    victim.holder = None
    victim.pos = person.pos
    if victim.iid in person.inventory:
        person.inventory.remove(victim.iid)
    memory_of(world, person, "action",
              f"背包太满了，把{victim.name}放在地上", importance=0.2)
    world.add_event("drop", f"{person.name} 在 {person.pos} 放下了{victim.name}",
                    actors=[person.pid], pos=person.pos, importance=0.1)
    return victim


def nearby_campfire(world: World, pos: tuple[int, int], radius: int = 1) -> Optional[Item]:
    for it in world.items_at(pos[0], pos[1], radius=radius):
        if it.kind == "campfire" and it.durability > 0:
            return it
    return None


# =====================================================================
# 移动
# =====================================================================

@register
@dataclass
class MoveTo(Action):
    """移动到目标地块。

    验证器会独立复核可达性 —— 这是文档 5.1 第 4 步「检查位置与环境」的具体实现，
    也让「AI 想去某处」和「世界允许去某处」成为两个分开的判断。
    """
    NAME = "move_to"
    LABEL = "移动"

    target: tuple[int, int] = (0, 0)
    path: list[tuple[int, int]] = field(default_factory=list)

    def describe(self) -> str:
        return f"前往 {tuple(self.target)}"

    def check(self, world: World, person: Person) -> Verdict:
        tx, ty = int(self.target[0]), int(self.target[1])
        self.target = (tx, ty)
        if not world.terrain.in_bounds(tx, ty):
            return Verdict.deny(f"目标 {self.target} 超出地图范围", ["in_bounds"])
        if not world.terrain.passable(tx, ty):
            return Verdict.deny(f"目标 {self.target} 是{world.terrain.biome_at(tx, ty)}，无法通行",
                                ["passable"])
        if person.pos == self.target:
            return Verdict.accept("已在目标地块")
        if not self.path:
            result = find_path_ex(world.terrain, person.pos, self.target)
            if result.path is None:
                if result.unreachable:
                    return Verdict.deny(f"从 {person.pos} 无法走到 {self.target}", ["reachable"])
                # 超预算：不能断言不可达，因此也不允许据此写入 reachable=False
                return Verdict.deny(f"通往 {self.target} 的路径太复杂，暂时算不出来",
                                    ["path_budget"])
            self.path = result.path
        return Verdict.accept(f"可达，需走 {len(self.path)} 格")

    def duration(self, world: World, person: Person) -> int:
        return max(1, math.ceil(len(self.path) / TILES_PER_TICK))

    def on_tick(self, world: World, person: Person) -> None:
        steps = TILES_PER_TICK
        while steps > 0 and self.path:
            person.pos = self.path.pop(0)
            steps -= 1
            observe_surroundings(world, person, radius=TRAVEL_SIGHT)
            person.fatigue = min(BODY_MAX, person.fatigue + 1.2)
            # 记下刚走过的地块，供「不要走回头路」使用
            key = world.tkey(person.pos[0], person.pos[1])
            person.trail.append(key)
            person.visited.add(key)
            if len(person.trail) > 16:
                del person.trail[:-16]

    def on_rejected(self, world: World, person: Person, verdict: Verdict) -> None:
        """走不到就记住走不到，避免每回合重复同一个无效提案。"""
        if "reachable" in verdict.unmet:
            key = world.tkey(self.target[0], self.target[1])
            tm = person.known_tiles.get(key)
            if tm is not None and tm.reachable:
                tm.reachable = False
                person.touch_tiles(key)

    def complete(self, world: World, person: Person) -> Outcome:
        observe_surroundings(world, person)
        return Outcome(True, f"{person.name} 抵达 {person.pos}")


# =====================================================================
# 观察
# =====================================================================

@register
@dataclass
class Observe(Action):
    """观察周围。文档 5.1 第 1 步「人物获取当前环境与个人记忆中的相关信息」。"""
    NAME = "observe"
    LABEL = "观察"

    def describe(self) -> str:
        return "观察周围环境"

    def check(self, world: World, person: Person) -> Verdict:
        return Verdict.accept()

    def complete(self, world: World, person: Person) -> Outcome:
        added = observe_surroundings(world, person)
        x, y = person.pos
        snap = world.terrain.resource_snapshot(x, y)
        notable = [f"{RESOURCE_LABEL[k]}{v:g}" for k, v in snap.items() if v >= 1.0]
        text = f"在{world.terrain.biome_at(x, y)}观察，可见：" + ("、".join(notable) if notable else "没有明显可用之物")
        memory_of(world, person, "observe", text, importance=0.25)
        return Outcome(True, text, log=[f"新认识地块 {added} 处"])


# =====================================================================
# 采集
# =====================================================================

@register
@dataclass
class Gather(Action):
    """采集自然资源。

    这里体现文档 5.1「验证：检查位置、材料、身体能力、工具、时间、环境和因果条件」：
    距离、资源存量、工具、体力都要过，缺一项就不发生。
    """
    NAME = "gather"
    LABEL = "采集"

    resource: str = "berry"
    pos: tuple[int, int] = (0, 0)

    def describe(self) -> str:
        label = RESOURCE_LABEL.get(self.resource, self.resource)
        return f"在 {tuple(self.pos)} 采集{label}"

    def check(self, world: World, person: Person) -> Verdict:
        self.pos = (int(self.pos[0]), int(self.pos[1]))
        if self.resource not in RESOURCE_KINDS or self.resource == "water":
            return Verdict.deny(f"无法采集「{self.resource}」", ["valid_resource"])
        if not world.terrain.in_bounds(*self.pos):
            return Verdict.deny("采集点超出地图范围", ["in_bounds"])
        if chebyshev(person.pos, self.pos) > 1:
            return Verdict.deny(f"离采集点太远（{chebyshev(person.pos, self.pos)} 格）", ["distance"])
        if person.health < 15:
            return Verdict.deny(f"{person.name} 过于虚弱，无法采集", ["health"])

        available = world.terrain.resource_at(self.pos[0], self.pos[1], self.resource)
        if available < 0.5:
            return Verdict.deny(
                f"这里已经没有{RESOURCE_LABEL.get(self.resource, self.resource)}了",
                ["resource_present"])

        role, with_tool, without_tool = TOOL_BONUS.get(self.resource, (None, 1.0, 1.0))
        if role and without_tool <= 0.0 and world.find_tool(person, role) is None:
            return Verdict.deny(
                f"没有趁手工具，无法获取{RESOURCE_LABEL.get(self.resource, self.resource)}",
                ["tool"], hint=f"需要工具角色：{role}")

        # 背包空间：不再直接拒绝。见 drop_least_valuable 的说明 ——
        # 直接拒绝会让工具永久占满背包，人物守着满地的浆果饿死。
        # 这里改为"验证器放行，结算时先扔一件再采"，让腾挪成为行动的一部分。
        return Verdict.accept(f"可采 {available:.1f}" +
                              ("（需先腾出背包空间）"
                               if inventory_is_full(person) else ""))

    def duration(self, world: World, person: Person) -> int:
        return GATHER_WORK.get(self.resource, 3)

    def on_rejected(self, world: World, person: Person, verdict: Verdict) -> None:
        """走到跟前才发现没有资源，就更新自己的地理知识。

        没有这一步，人物会一直按过时的记忆反复去同一个被采空的地方
        （原型实测中出现过 390 次无效重复提案）。
        """
        tm = person.known_tiles.get(world.tkey(self.pos[0], self.pos[1]))
        if tm is not None:
            tm.resources[self.resource] = world.terrain.resource_at(
                self.pos[0], self.pos[1], self.resource)
            tm.seen_tick = world.tick
            person.touch_tiles(world.tkey(self.pos[0], self.pos[1]))

    def complete(self, world: World, person: Person) -> Outcome:
        role, with_tool, without_tool = TOOL_BONUS.get(self.resource, (None, 1.0, 1.0))
        tool = world.find_tool(person, role) if role else None
        mult = with_tool if tool else without_tool

        x, y = self.pos
        base = GATHER_YIELD.get(self.resource, 3.0) * mult
        want = base * world.rng.stream(f"gather/{self.resource}").uniform(0.8, 1.2)
        got = world.terrain.take_resource(x, y, self.resource, want)
        if got < 0.2:
            return Outcome(False, f"{RESOURCE_LABEL.get(self.resource, self.resource)}已被采空")

        kind = YIELD_ITEM[self.resource]
        qty = max(1, int(round(got / 2.0))) if kind == "meat" else max(1, int(round(got / 1.5)))
        quality = round(0.7 + 0.3 * world.rng.stream("gather/quality").random(), 3)
        # 采集会磨损工具：文档 6.1 第 4 层要求世界遗留物有自己的生命周期
        if tool is not None and tool.durability > 0:
            tool.durability = max(0.0, tool.durability - 1.0)

        # 背包满了就先扔掉最不值钱的东西。食物本身受保护，
        # 因此这里扔掉的一定是材料或多余的工具。
        dropped = None
        while inventory_is_full(person):
            victim = drop_least_valuable(world, person)
            if victim is None:
                break
            dropped = victim
        if inventory_is_full(person):
            return Outcome(False, "背包实在腾不出空间")

        item = world.spawn_item(kind, holder=person.pid, qty=qty, quality=quality,
                                created_by=person.pid)
        # 采完之后顺手记下这处还剩多少，下一次决策才不会白跑
        tm = person.known_tiles.get(world.tkey(x, y))
        if tm is not None:
            tm.resources[self.resource] = world.terrain.resource_at(x, y, self.resource)
            tm.seen_tick = world.tick
            person.touch_tiles(world.tkey(x, y))
        label = RESOURCE_LABEL.get(self.resource, self.resource)
        text = f"采集到 {item.name} ×{qty}"
        memory_of(world, person, "action", f"在 {self.pos} 采集{label}，得到 {item.name}×{qty}",
                  importance=0.3, tags={"resource": self.resource})
        person.traits["curious"] = min(1.0, person.traits.get("curious", 0.0) + 0.002)
        log = [f"{self.resource} 存量 -{got:.1f}",
               "工具耐久 -1" if tool else "徒手采集"]
        if dropped is not None:
            log.append(f"背包满了，放下{dropped.name}")
        return Outcome(True, text, log=log)


# =====================================================================
# 进食 / 饮水 / 休息
# =====================================================================

@register
@dataclass
class Eat(Action):
    """进食。若身边有火堆且掌握「烹煮」知识，生肉会变成熟肉。"""
    NAME = "eat"
    LABEL = "进食"

    iid: int = 0
    cooked: bool = False

    def describe(self) -> str:
        return "进食"

    def check(self, world: World, person: Person) -> Verdict:
        item = world.item(self.iid)
        if item is None or item.holder != person.pid:
            return Verdict.deny("没有这件物品", ["has_item"])
        if item.definition.category != "food":
            return Verdict.deny(f"{item.name} 不是食物", ["is_food"])
        if person.hunger < 5.0:
            return Verdict.deny(f"{person.name} 并不饥饿", ["hungry"])
        camp = nearby_campfire(world, person.pos)
        if item.kind == "meat" and camp is not None and person.knows("concept:cooking"):
            self.cooked = True
        return Verdict.accept()

    def complete(self, world: World, person: Person) -> Outcome:
        item = world.item(self.iid)
        if item is None:
            return Outcome(False, "食物已不存在")
        d = item.definition
        nutrition = d.nutrition
        log: list[str] = []
        text = f"吃掉了 {item.name}"

        if self.cooked:
            nutrition *= 1.0
            item.kind = "cooked_meat"
            d = ITEM_DEFS["cooked_meat"]
            nutrition = d.nutrition
            log.append("借助火堆烤熟")
            text = f"烤熟并吃掉了{item.name}"
        elif item.kind == "meat":
            if world.rng.stream("eat/raw").chance(0.15):
                person.health = max(0.0, person.health - 6.0)
                log.append("生肉让你肠胃不适，健康 -6")
                memory_of(world, person, "danger", "吃了生肉，身体不舒服", importance=0.6)

        person.hunger = max(0.0, person.hunger - nutrition)
        item.qty -= 1
        if item.qty <= 0:
            world.remove_item(item.iid)
        memory_of(world, person, "action", text, importance=0.25)
        return Outcome(True, text, log=log + [f"饥饿 -{nutrition:.0f}"])


@register
@dataclass
class Drink(Action):
    NAME = "drink"
    LABEL = "饮水"

    pos: tuple[int, int] = (0, 0)

    def describe(self) -> str:
        return "饮水"

    def check(self, world: World, person: Person) -> Verdict:
        self.pos = (int(self.pos[0]), int(self.pos[1]))
        if not world.terrain.in_bounds(*self.pos):
            return Verdict.deny("取水点超出地图范围", ["in_bounds"])
        if world.terrain.biome_at(*self.pos) != "water":
            return Verdict.deny(f"{self.pos} 不是水域", ["water_tile"])
        if chebyshev(person.pos, self.pos) > 1:
            return Verdict.deny("离水边太远", ["distance"])
        if person.thirst < 5.0:
            return Verdict.deny(f"{person.name} 并不口渴", ["thirsty"])
        return Verdict.accept()

    def complete(self, world: World, person: Person) -> Outcome:
        took = world.terrain.take_resource(self.pos[0], self.pos[1], "water", 8.0)
        relief = 45.0 if took > 0.1 else 20.0
        person.thirst = max(0.0, person.thirst - relief)
        memory_of(world, person, "action", f"在 {self.pos} 喝了水", importance=0.2)
        return Outcome(True, "喝足了水", log=[f"口渴 -{relief:.0f}"])


@register
@dataclass
class Rest(Action):
    """休息。恢复过程放在 on_tick 里逐 tick 推进，而不是瞬间完成。"""
    NAME = "rest"
    LABEL = "休息"

    ticks: int = 6

    def describe(self) -> str:
        return f"休息 {self.ticks} 小时"

    def check(self, world: World, person: Person) -> Verdict:
        return Verdict.accept()

    def duration(self, world: World, person: Person) -> int:
        return max(1, min(24, int(self.ticks)))

    def on_tick(self, world: World, person: Person) -> None:
        person.fatigue = max(0.0, person.fatigue - 9.0)
        if person.health < BODY_MAX * 0.8:
            person.health = min(BODY_MAX, person.health + 0.8)

    def interrupts_sleep(self) -> bool:
        return True

    def complete(self, world: World, person: Person) -> Outcome:
        memory_of(world, person, "action", "休息了一段时间，体力恢复", importance=0.1)
        return Outcome(True, "休息结束", log=[f"疲劳恢复至 {person.fatigue:.0f}"])


# =====================================================================
# 物品搬运（世界遗留物的转移）
# =====================================================================

@register
@dataclass
class PickUp(Action):
    NAME = "pick_up"
    LABEL = "拾取"

    iid: int = 0

    def describe(self) -> str:
        return "拾取物品"

    def check(self, world: World, person: Person) -> Verdict:
        item = world.item(self.iid)
        if item is None:
            return Verdict.deny("这件物品不存在", ["exists"])
        if item.holder is not None:
            owner = world.people.get(item.holder)
            return Verdict.deny(f"物品在 {owner.name if owner else '他人'} 手中", ["free_item"])
        if item.pos is None or chebyshev(person.pos, item.pos) > 1:
            return Verdict.deny("物品不在身边", ["distance"])
        if len(person.inventory) >= INVENTORY_LIMIT:
            return Verdict.deny("随身物品已满", ["inventory_space"])
        return Verdict.accept()

    def complete(self, world: World, person: Person) -> Outcome:
        item = world.item(self.iid)
        if item is None:
            return Outcome(False, "物品已不存在")
        item.holder = person.pid
        item.pos = None
        person.inventory.append(item.iid)
        return Outcome(True, f"{person.name} 拾起了{item.name}")


@register
@dataclass
class Drop(Action):
    NAME = "drop"
    LABEL = "放下"

    iid: int = 0

    def describe(self) -> str:
        return "放下物品"

    def check(self, world: World, person: Person) -> Verdict:
        item = world.item(self.iid)
        if item is None or item.holder != person.pid:
            return Verdict.deny("没有持有这件物品", ["has_item"])
        return Verdict.accept()

    def complete(self, world: World, person: Person) -> Outcome:
        item = world.item(self.iid)
        if item is None:
            return Outcome(False, "物品已不存在")
        item.holder = None
        item.pos = person.pos
        if item.iid in person.inventory:
            person.inventory.remove(item.iid)
        # 放下重要物品进入客观历史，成为后世可能发现的遗迹（文档 6.1 第 4 层）
        if item.definition.category in ("tool", "fixture"):
            world.add_event("left_behind", f"{person.name} 在 {person.pos} 留下了{item.name}",
                            actors=[person.pid], pos=person.pos, importance=0.35)
        return Outcome(True, f"{person.name} 放下了{item.name}")


@register
@dataclass
class Wait(Action):
    """有意等待。用于表示「暂时没有值得做的事」，而不是空转。"""
    NAME = "wait"
    LABEL = "等待"

    ticks: int = 1

    def describe(self) -> str:
        return f"等待 {self.ticks} 小时"

    def check(self, world: World, person: Person) -> Verdict:
        return Verdict.accept()

    def duration(self, world: World, person: Person) -> int:
        return max(1, min(12, int(self.ticks)))

    def complete(self, world: World, person: Person) -> Outcome:
        return Outcome(True, "等待结束")


@register
@dataclass
class Plant(Action):
    """种地：把种子种下去，慢慢长出食物。"""
    NAME = "plant"
    LABEL = "种植"

    pos: tuple[int, int] = (0, 0)

    def describe(self) -> str:
        return f"在 {tuple(self.pos)} 种下种子"

    def check(self, world: World, person: Person) -> Verdict:
        self.pos = (int(self.pos[0]), int(self.pos[1]))
        if not world.terrain.in_bounds(*self.pos):
            return Verdict.deny("超出地图范围", ["in_bounds"])
        if chebyshev(person.pos, self.pos) > 1:
            return Verdict.deny("离得太远", ["distance"])
        x, y = self.pos
        if world.terrain.farm[y, x] > 5:
            return Verdict.deny("这里已经种过了", ["already_planted"])
        if person.health < 20:
            return Verdict.deny("过于虚弱，无法种地", ["health"])
        return Verdict.accept("可以种地")

    def duration(self, world: World, person: Person) -> int:
        return 4

    def complete(self, world: World, person: Person) -> Outcome:
        x, y = self.pos
        world.terrain.farm[y, x] = 10.0  # 刚种下，10%
        world.terrain.farmer[y, x] = person.pid
        memory_of(world, person, "action", f"在 {self.pos} 种下了种子", importance=0.4)
        return Outcome(True, f"{person.name} 在 {self.pos} 种下了种子")


@register
@dataclass
class Harvest(Action):
    """收获：把成熟的庄稼收回来。"""
    NAME = "harvest"
    LABEL = "收获"

    pos: tuple[int, int] = (0, 0)

    def describe(self) -> str:
        return f"在 {tuple(self.pos)} 收获庄稼"

    def check(self, world: World, person: Person) -> Verdict:
        self.pos = (int(self.pos[0]), int(self.pos[1]))
        if not world.terrain.in_bounds(*self.pos):
            return Verdict.deny("超出地图范围", ["in_bounds"])
        if chebyshev(person.pos, self.pos) > 1:
            return Verdict.deny("离得太远", ["distance"])
        x, y = self.pos
        if world.terrain.farm[y, x] < 60:
            return Verdict.deny("庄稼还没成熟", ["not_ready"])
        if len(person.inventory) >= INVENTORY_LIMIT:
            return Verdict.deny("随身物品已满", ["inventory_space"])
        return Verdict.accept("可以收获")

    def duration(self, world: World, person: Person) -> int:
        return 3

    def complete(self, world: World, person: Person) -> Outcome:
        x, y = self.pos
        growth = world.terrain.farm[y, x]
        qty = max(2, int(growth / 10))
        item = world.spawn_item("berry", holder=person.pid, qty=qty,
                                created_by=person.pid)
        # 收完地就荒了
        world.terrain.farm[y, x] = 0.0
        world.terrain.farmer[y, x] = -1
        memory_of(world, person, "action", f"在 {self.pos} 收获了 {qty} 份粮食", importance=0.5)
        return Outcome(True, f"{person.name} 收获了 {qty} 份粮食")


@register
@dataclass
class BuildShelter(Action):
    """建遮蔽：从露天变成简易棚，再变成房子。"""
    NAME = "build_shelter"
    LABEL = "建遮蔽"

    pos: tuple[int, int] = (0, 0)

    def describe(self) -> str:
        return f"在 {tuple(self.pos)} 建造遮蔽"

    def check(self, world: World, person: Person) -> Verdict:
        self.pos = (int(self.pos[0]), int(self.pos[1]))
        if not world.terrain.in_bounds(*self.pos):
            return Verdict.deny("超出地图范围", ["in_bounds"])
        if chebyshev(person.pos, self.pos) > 1:
            return Verdict.deny("离得太远", ["distance"])
        x, y = self.pos
        current = world.terrain.shelter[y, x]
        if current >= 2:
            return Verdict.deny("这里已经有房子了", ["max_level"])
        if person.health < 20:
            return Verdict.deny("过于虚弱，无法建造", ["health"])
        # 需要木头
        wood = world.find_item(person, "wood")
        if wood is None or wood.qty < 2:
            return Verdict.deny("需要至少2份木头", ["needs_wood"])
        return Verdict.accept(f"可以建遮蔽（当前等级 {int(current)}）")

    def duration(self, world: World, person: Person) -> int:
        return 6

    def complete(self, world: World, person: Person) -> Outcome:
        x, y = self.pos
        # 消耗木头
        wood = world.find_item(person, "wood")
        if wood:
            wood.qty -= 2
            if wood.qty <= 0:
                person.inventory.remove(wood.iid)
                del world.items[wood.iid]
        # 升级遮蔽
        world.terrain.shelter[y, x] = min(2.0, world.terrain.shelter[y, x] + 1.0)
        level = int(world.terrain.shelter[y, x])
        level_name = ["露天", "简易棚", "房子"][level]
        memory_of(world, person, "action", f"在 {self.pos} 建了{level_name}", importance=0.6)
        world.add_event("build", f"{person.name} 在 {self.pos} 建了{level_name}",
                        actors=[person.pid], pos=self.pos, importance=0.5)
        return Outcome(True, f"{person.name} 建了{level_name}")