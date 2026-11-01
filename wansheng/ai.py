# -*- coding: utf-8 -*-
"""AI 层：认知隔离的观察视图、意图、脚本脑、宣称型脑、LLM 适配骨架、调度器。

对应设计文档：
- 3.2 人物认知与地图信息：AI 只能看到人物自己知道的信息。本模块用 PersonView
  强制实现这一点 —— 视图里根本没有全局地图这个字段。
- 4.2 分工：AI 负责目标形成、计划、判断、对话、假设；客观状态由模拟系统维护。
- 4.3 不要求所有人物每秒调用 AI：AiScheduler 只在需要决策时轮询。
- 5.1 硬性约束：AI 的输出分成「自由表达」与「结构化提议」两部分。
  自由表达（含宣称）只进日志；只有结构化提议会走验证器。
- 10.1 / 12 章：本地与在线模型可替换，模型不可用时基础模拟继续运行。
"""
from __future__ import annotations

import json
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from types import MappingProxyType
from typing import Any, Mapping, Optional, Protocol

from .actions import Action, build_action, safe_action
from .actions_basic import (
    BuildShelter, Drink, Eat, Gather, MoveTo, Observe, PickUp, Rest, Wait, chebyshev,
)
from .actions_craft import Craft, Experiment, MakeDesign
from .actions_social import Teach, Talk
from .config import season_index
from .model import (
    CLAIM_TEXT_LIMIT as _CLAIM_TEXT_LIMIT,
    CONCEPTS,
    GOAL_TEXT_LIMIT as _GOAL_TEXT_LIMIT,
    INNATE_CONCEPTS,
    ITEM_DEFS,
    RECIPES,
    Person,
    TileMemory,
    TileSnapshot,
)
from .world import RESOURCE_LABEL, World

# =====================================================================
# 一、观察视图：AI 能看到的一切
# =====================================================================
# TileSnapshot（不可变地块快照）定义在 model.py 里，因为缓存由 Person 持有；
# 这里只是把模型层的快照暴露成视图类型。
TileView = TileSnapshot


def _frozen_tile(tm: TileMemory) -> TileView:
    """把地块冻成不可变快照。

    必须**拷贝**资源字典内容，不能直接 `tuple(tm.resources.items())`。
    后者虽然结果是 tuple，但里面的 dict 会随资源再生原地变化，
    而快照本身不会被更新 —— 于是缓存里躺着的是过期数据。
    原型就因为这一点出现过「60 人 30 天全部饿死」：AI 一直按第一次看到的
    资源量做决策，以为自己知道哪里有食物，而世界的存量早就变了。
    快照的成本是 6 个键值对，比起"看见过时世界"的代价可以忽略。
    """
    return TileView(
        biome=tm.biome,
        resources=tuple((k, float(v)) for k, v in tm.resources.items()),
        seen_tick=tm.seen_tick,
        explorable=bool(tm.explorable),
        elevation=float(tm.elevation),
        reachable=bool(tm.reachable),
    )


class TileMapView(Mapping):
    """known_tiles 的只读视图。

    按键惰性冻结：构建视图的开销与人物已知地块数无关，被访问过的地块只冻结一次。
    缓存挂在 Person 上（person.tile_cache），并在该地块被写入时按 key 精确失效
    （见 Person.touch_tiles）。不做这层缓存的话，每人每次决策都要把几百个地块
    重新冻结一遍 —— 实测占全部耗时的 ~25%。
    """

    __slots__ = ("_src", "_cache")

    def __init__(self, src: dict[int, TileMemory], cache: dict[int, TileView]):
        self._src = src
        self._cache = cache

    def __getitem__(self, key: int) -> TileView:
        v = self._cache.get(key)
        if v is None:
            v = _frozen_tile(self._src[key])
            self._cache[key] = v
        return v

    def __iter__(self):
        return iter(self._src)

    def __len__(self) -> int:
        return len(self._src)

    def __contains__(self, key) -> bool:
        return key in self._src


@dataclass(frozen=True)
class PersonView:
    """某个人物在某一时刻所能知道的信息。

    这是 AI 与世界的唯一接口。刻意不包含：
      - 全局地图（只有 known_tiles）
      - 他人的背包与知识
      - 客观历史事件表
    因此模型无论多强，都无法凭视图直接「知道」世界真相。

    **整个视图是只读的**：所有字段都是不可变类型（tuple / frozenset /
    不可变 dataclass），没有任何一条路径能从视图回到世界状态。
    这不是靠约定，是靠类型。
    """
    tick: int
    day: float
    pid: int
    name: str
    pos: tuple[int, int]
    hunger: float
    thirst: float
    fatigue: float
    health: float
    warmth: float                                       # 体温 0~100
    season: int                                         # 0春 1夏 2秋 3冬
    shelter: int                                        # 脚下遮蔽等级 0露天 1棚 2房

    inventory: tuple[tuple[int, str, str, int], ...]      # (iid, kind, 名称, 数量)
    tools: tuple[str, ...]                                 # 可用工具角色
    known_concepts: tuple[str, ...]
    known_recipes: tuple[str, ...]                         # 已解锁可做的配方
    memories: tuple[str, ...]
    nearby_people: tuple[tuple[int, str, int], ...]        # (pid, 名字, 距离)
    # 「我通过交谈了解到某人已经掌握的东西」。这是社会认知，不是全知。
    known_of_others: tuple[tuple[int, tuple[str, ...]], ...]
    goal_kind: Optional[str]
    goal_text: Optional[str]
    last_result: Optional[str]

    # 只读地块快照。键为 y*width+x。
    known_tiles: Mapping[int, TileView] = field(default_factory=dict)
    # 人物自己的性格倾向。出生时为空，随经历长出（文档 2 章：不预设固定性格标签）
    traits: tuple[tuple[str, float], ...] = ()
    # 刚走过的地块，用来避免走回头路
    trail: tuple[int, ...] = ()
    # 亲自站过的地块。搜索（例如找水）时只朝没去过的地方走。
    visited: frozenset[int] = frozenset()
    # 我对附近每个人的信任度。只有实际互动过的人才有记录，默认中性0.5
    trust_of_others: tuple[tuple[int, float], ...] = ()

    def trait(self, name: str, default: float = 0.0) -> float:
        for k, v in self.traits:
            if k == name:
                return v
        return default

    def tile(self, x: int, y: int, width: int) -> Optional[TileView]:
        return self.known_tiles.get(y * width + x)


def build_view(world: World, person: Person, last_result: Optional[str] = None) -> PersonView:
    """构建观察视图。这是「观察」这一步的唯一实现（文档 5.1 第 1 步）。"""
    inv = []
    roles = set()
    for it in world.held_items(person):
        inv.append((it.iid, it.kind, it.name, it.qty))
        role = it.definition.tool_role
        if role and (it.definition.durability <= 0 or it.durability > 0):
            roles.add(role)

    recipes = [r.key for r in RECIPES.values()
               if all(person.knows(c) for c in r.concepts)]

    # 记忆必须取**时间上最近**的若干条，见 Person.recent_memories 的说明。
    recent = person.recent_memories(6)

    nearby = []
    for other in world.living():
        if other.pid == person.pid:
            continue
        d = chebyshev(person.pos, other.pos)
        if d <= world.cfg.sight_radius:
            nearby.append((other.pid, other.name, d))
    nearby.sort(key=lambda t: (t[2], t[0]))

    return PersonView(
        tick=world.tick,
        day=round(world.day, 2),
        pid=person.pid,
        name=person.name,
        pos=person.pos,
        hunger=round(person.hunger, 1),
        thirst=round(person.thirst, 1),
        fatigue=round(person.fatigue, 1),
        health=round(person.health, 1),
        warmth=round(person.warmth, 1),
        season=season_index(world.day),
        shelter=int(world.terrain.shelter[person.pos[1], person.pos[0]]),
        inventory=tuple(inv),
        tools=tuple(sorted(roles)),
        known_concepts=tuple(sorted(person.knowledge)),
        known_recipes=tuple(sorted(recipes)),
        memories=tuple(m.text for m in recent),
        nearby_people=tuple(nearby[:6]),
        known_of_others=tuple((pid, tuple(sorted(keys)))
                              for pid, keys in sorted(person.social_map.items())),
        trust_of_others=tuple((pid, round(rel.trust, 2))
                              for pid, rel in sorted(person.relationships.items())),
        goal_kind=person.goal.kind if person.goal else None,
        goal_text=person.goal.text if person.goal else None,
        last_result=last_result,
        known_tiles=TileMapView(person.known_tiles, person.tile_cache),
        traits=tuple(sorted(person.traits.items())),
        trail=tuple(person.trail),
        visited=frozenset(person.visited),
    )


# =====================================================================
# 二、意图：AI 的输出边界
# =====================================================================

@dataclass
class Intent:
    """AI 的一次决策输出。

    text     —— 自由表达。可以包含任何说法，包括不实宣称。
    claims   —— 结构化宣称。会被拿去与世界状态**核对**，但永远不会改动世界状态。
    action   —— 结构化提议。只有它会进入行动验证器。
    """
    text: str = ""
    action: Optional[Action] = None
    claims: list[dict] = field(default_factory=list)
    goal_kind: Optional[str] = None
    goal_text: Optional[str] = None


def verify_claim(world: World, person: Person, claim: dict) -> tuple[bool, str]:
    """把 AI 的宣称与世界状态核对。

    这是文档 5.1 硬性约束的检测器：即使宣称属实，也只是「一致」；
    世界状态不会因为这句话发生任何变化。
    """
    kind = str(claim.get("kind", "statement"))
    if kind == "has_item":
        item_kind = str(claim.get("item", ""))
        have = world.count_held(person, item_kind)
        if have > 0:
            return True, f"背包中确有 {item_kind}×{have}，宣称与世界状态一致（但状态并未因此改变）"
        return False, f"背包中没有 {item_kind}，宣称无法被世界状态证实"
    if kind == "did_action":
        # 「做过某事」只能按**事件类型**核对，不能按文本子串。
        # 原型第一版是 `target in ev.text`，于是宣称「失败」会匹配到任意一条含
        # "失败"二字的事件（例如"模型调用失败"），任何两个字的宣称都能蒙对。
        target = str(claim.get("action", ""))
        if not target:
            return False, "宣称没有指明是哪一类行动，无法核对"
        for ev in reversed(world.events[-200:]):
            if person.pid in ev.actors and ev.kind == target:
                return True, f"客观历史中存在此类事件「{ev.text}」，宣称与世界状态一致"
        return False, f"客观历史中查不到「{target}」这类事件，宣称无法被世界状态证实"
    return False, "该宣称类型无法被世界状态验证"


# 宣称文本的长度上限。AI 可以自由表达，但不应能把任意大小的字符串塞进存档。
CLAIM_TEXT_LIMIT = _CLAIM_TEXT_LIMIT
GOAL_TEXT_LIMIT = _GOAL_TEXT_LIMIT


def apply_claims(world: World, person: Person, claims: list[dict]) -> list[str]:
    """记录并核对宣称。返回用于日志的说明，不返回任何状态变更。"""
    logs: list[str] = []
    for claim in claims:
        if not isinstance(claim, dict):
            continue
        text = str(claim.get("text", claim.get("kind", "宣称")))[:CLAIM_TEXT_LIMIT]
        consistent, reason = verify_claim(world, person, claim)
        world.record_claim(person.pid, text, accepted=consistent, reason=reason)
        logs.append(f"宣称「{text}」→ {reason}")
    return logs


# =====================================================================
# 三、头脑接口
# =====================================================================

class Brain(Protocol):
    """AI 思考接口（文档 4.2 右列）。实现者只能读 PersonView，只能写 Intent。"""

    def decide(self, view: PersonView) -> Optional[Intent]:
        ...


# =====================================================================
# 四、脚本脑：不依赖任何模型的确定性决策
# =====================================================================
# 它的存在有两个目的：
#   1. 阶段一没有接入真实模型也能跑通完整闭环，用于验证规则本身。
#   2. 作为 LLMBrain 的对照基线。两者输出同一种 Intent，规则层完全一样。

def _nearest_known(view: PersonView, width: int, predicate) -> Optional[tuple[int, int]]:
    """在人物自己已知的地块里找最近目标，而不是在全局地图里找。

    会自动跳过两种地块：据他所知走不到的，以及他刚走过的地方（避免走回头路）。
    """
    best, best_d = None, 10 ** 9
    px, py = view.pos
    trail = set(view.trail)
    for key, tm in view.known_tiles.items():
        if not tm.reachable or key in trail:
            continue
        x, y = key % width, key // width
        if not predicate(x, y, tm):
            continue
        d = max(abs(x - px), abs(y - py))
        if d < best_d:
            best_d, best = d, (x, y)
    return best


class ScriptedBrain:
    """需求优先级的规则脑。所有判断都只基于 PersonView。"""

    name = "scripted"

    def __init__(self, style: str = "balanced", width: int = 64):
        self.style = style
        # known_tiles 的键是 y*width+x，因此脑需要知道地图宽度才能解读自己的地理知识。
        self.width = width

    # ---- 小工具 ----
    @staticmethod
    def _food(view: PersonView):
        for iid, kind, _, _ in view.inventory:
            d = ITEM_DEFS.get(kind)
            if d and d.category == "food":
                return iid, kind
        return None

    @staticmethod
    def _count(view: PersonView, kind: str) -> int:
        return sum(q for _, k, _, q in view.inventory if k == kind)

    def _approach(self, view: PersonView, target: tuple[int, int]):
        """如果目标本身不可通行（例如水域），改走到它旁边已知的可通行地块。

        这一步很关键：人物不能走进水里，但可以走到水边喝水。

        注意：这里必须先判断邻格是否在地图内，不能直接用 (y+dy)*width+(x+dx)。
        x=0 时 x-1=-1，线性键会回绕到上一行最后一列，把一个 9 格以外的地块
        当成"左邻"。原型里这里踩过，复核给出了复现：目标 (0,5)、宽度 10 时
        `_approach` 返回了 (-1, 5)，实际被解析成 (9, 4)。
        """
        x, y = target
        tm = view.known_tiles.get(y * self.width + x)
        if tm is None or tm.explorable:
            return target
        best, best_d = None, 10 ** 9
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                nx, ny = x + dx, y + dy
                if nx < 0 or ny < 0 or nx >= self.width:
                    continue
                ntm = view.known_tiles.get(ny * self.width + nx)
                if ntm is None or not ntm.explorable or not ntm.reachable:
                    continue
                d = max(abs(nx - view.pos[0]), abs(ny - view.pos[1]))
                if d < best_d:
                    best_d, best = d, (nx, ny)
        return best if best is not None else target

    def _goto_or_do(self, view: PersonView, width: int, target, make_action):
        """距离目标 1 格以内就直接做，否则先走过去。这是「计划」的最小形式。"""
        if target is None:
            return None
        if chebyshev(view.pos, target) <= 1:
            return make_action(target)
        dest = self._approach(view, target)
        if chebyshev(view.pos, dest) <= 1 and chebyshev(view.pos, target) <= 1:
            return make_action(target)
        return MoveTo(target=dest)

    # ---- 主决策 ----
    def decide(self, view: PersonView) -> Optional[Intent]:
        return self._decide(view, self.width)

    def _decide(self, view: PersonView, width: Optional[int] = None) -> Optional[Intent]:
        width = self.width if width is None else width

        # 0. 体力见底时必须先休息。
        #    这一条必须排在需求之前：验证器会因为力竭拒绝一切移动，
        #    如果脑还在提议「去找水」，人物就会原地站到死。规则层不许作弊，
        #    所以这里必须让决策层理解规则本身的约束。
        if view.fatigue > 88:
            return Intent(text="实在走不动了，先睡一觉", action=Rest(ticks=6),
                          goal_kind="survive", goal_text="恢复体力")

        # 0.5 冬天取暖优先于一切需求（仅次于力竭）。
        #    修好体温量纲后，冬天露天 -36/天，两天就冻僵、五小时就死。
        #    而 BuildShelter 行动类一直存在、却从不被提议，于是没人建房子，
        #    人人露天过冬，所有种子都在第 196 天全灭。这里补上这条决策：
        #    - 都快冻僵了（warmth < 35）且脚下没遮蔽 → 立刻搭个棚子
        #    - 深秋/冬天脚下还是露天、手上有木头 → 提前建遮蔽
        if view.season in (2, 3):
            if view.warmth < 35 and view.shelter < 1:
                return Intent(text="太冷了，赶紧搭个棚子",
                              action=BuildShelter(pos=view.pos),
                              goal_kind="survive", goal_text="建遮蔽取暖")
            if view.warmth < 50 and view.shelter < 2 and self._count(view, "wood") >= 2:
                return Intent(text="冬天要来了，先把遮蔽建好",
                              action=BuildShelter(pos=view.pos),
                              goal_kind="survive", goal_text="过冬前建好遮蔽")

        # 1. 口渴
        if view.thirst > 55:
            spot = _nearest_known(view, width,
                                  lambda x, y, tm: tm.biome == "water")
            if spot is not None:
                act = self._goto_or_do(view, width, spot, lambda t: Drink(pos=t))
                if act is not None:
                    return Intent(text="渴了，去喝水", action=act,
                                  goal_kind="survive", goal_text="找到稳定水源")
            else:
                # 没有任何关于水的记忆时，往低处走 —— 水在低处，这是人物自己的推理。
                return Intent(text="不知道水在哪，顺着地势往低处找找",
                              action=self._explore(view, width, prefer_low=True),
                              goal_kind="explore", goal_text="找到水源")

        # 2. 饥饿
        if view.hunger > 58:
            food = self._food(view)
            if food is not None:
                iid, kind = food
                return Intent(text=f"饿了，吃掉{ITEM_DEFS[kind].name}", action=Eat(iid=iid),
                              goal_kind="survive", goal_text="填饱肚子")
            spot = None
            for threshold in (4.0, 1.0):
                spot = _nearest_known(
                    view, width,
                    lambda x, y, tm, th=threshold: tm.resource("berry") > th)
                if spot is not None:
                    break
            if spot is not None:
                act = self._goto_or_do(view, width, spot, lambda t: Gather(resource="berry", pos=t))
                return Intent(text="饿了，去采浆果", action=act,
                              goal_kind="survive", goal_text="找到食物")
            return Intent(text="附近没有食物，得走远一点",
                          action=self._explore(view, width),
                          goal_kind="explore", goal_text="找到食物")

        # 3. 疲劳
        if view.fatigue > 68:
            hours = 6 if view.fatigue > 80 else 3
            return Intent(text=f"累了，休息 {hours} 小时", action=Rest(ticks=hours),
                          goal_kind="survive", goal_text="恢复体力")

        # 4. 传授：遇到不会某项知识的人，就教他（知识传播需要实际路径）
        # 优先教信任度高的人（社会关系系统 V1）
        trust_map = {pid: trust for pid, trust in view.trust_of_others}
        candidates: list[tuple[float, int, str, list[str]]] = []
        for pid, name, dist in view.nearby_people:
            if dist > 2:
                continue
            # 只教那些我还没有确认过对方已经掌握的（social_map 来自实际交谈）
            already: set[str] = set()
            for opid, keys in view.known_of_others:
                if opid == pid:
                    already = set(keys)
                    break
            teachable = [k for k in view.known_concepts
                         if k in CONCEPTS and k not in INNATE_CONCEPTS and k not in already]
            if teachable:
                trust = trust_map.get(pid, 0.5)  # 没见过的人默认中性0.5
                candidates.append((trust, pid, name, teachable))
        if candidates:
            # 按信任度从高到低排序，优先教最信任的人
            candidates.sort(key=lambda x: -x[0])
            _, pid, name, teachable = candidates[0]
            key = sorted(teachable)[-1]
            trust = trust_map.get(pid, 0.5)
            trust_note = "（老朋友）" if trust > 0.6 else ""
            return Intent(text=f"把「{CONCEPTS[key].label}」告诉{name}{trust_note}",
                          action=Teach(target=pid, key=key),
                          goal_kind="teach", goal_text="把知识传给其他人")

        # 5. 制造：材料齐备且已解锁配方
        craftable = self._pick_craft(view)
        if craftable is not None:
            r = RECIPES[craftable]
            return Intent(text=f"材料够了，做{r.name}", action=Craft(recipe=craftable),
                          goal_kind="craft", goal_text=f"造出{r.name}")

        # 6. 采集：先把手边的材料凑齐，试错才有着落
        for res, need in (("stone", 2), ("wood", 2), ("fiber", 2)):
            if self._count(view, res) < need:
                spot = _nearest_known(view, width,
                                      lambda x, y, tm, r=res: tm.resource(r) > 1.0)
                if spot is not None:
                    act = self._goto_or_do(view, width, spot,
                                           lambda t, r=res: Gather(resource=r, pos=t))
                    if act is not None:
                        return Intent(text=f"手边缺{RESOURCE_LABEL[res]}，去采一些", action=act,
                                      goal_kind="gather", goal_text=f"储备{RESOURCE_LABEL[res]}")

        # 7. 试错：这是知识进入世界的唯一自然来源
        candidate = self._pick_experiment(view)
        if candidate is not None:
            return Intent(text=f"试试看能不能弄明白「{CONCEPTS[candidate].label}」",
                          action=Experiment(concept=candidate),
                          goal_kind="explore", goal_text="弄懂身边的东西")

        # 7.5 发明：手上有余料、又已经会做几样东西时，试着造一件世界上还没有的。
        #     文档 5.3 要求允许出现开发者未预先设计过的物品，而这条路径必须真的有人走，
        #     否则 MakeDesign 只是"实现了但从未执行过"。放在实验与探索之后，
        #     所以它只在人物吃饱、不渴、不累、材料有余的时候才发生。
        design = self._pick_design(view)
        if design is not None:
            return Intent(text=f"想试着做一个「{design['name']}」", action=MakeDesign(design=design),
                          goal_kind="invent", goal_text="造出别人没做过的东西")

        # 8. 探索（好奇心高的人探索意愿更强，门槛更低）
        curious = view.trait("curious", 0.5)
        explore_threshold = 400 - int(curious * 200)  # 好奇心高的人300地块就想探索
        if len(view.known_tiles) < explore_threshold:
            return Intent(text="去没看过的地方看看", action=self._explore(view, width),
                          goal_kind="explore", goal_text="探索周围")

        # 9. 无事可做
        return Intent(text="暂时没什么要做的", action=Observe(),
                      goal_kind="idle", goal_text="观察世界")

    def _pick_design(self, view: PersonView):
        """试着提出一件世界上还没有的物品。

        这是文档 5.3「允许出现开发者未预先逐项设计的物品」的执行路径。
        刻意做成"按一个人物已有的知识与材料去拼"，而不是随便乱发明：

        - 必须已经掌握「锐利边缘」或「绑扎」，否则他连能做什么都无从想象
        - 材料必须手上真有（验证器还会再查一遍，这里只是提前筛掉明显不行的）
        - 每人用 pid 派生的确定性偏好选方向，因此不同的人会往不同方向发明，
          而同一个人每次都稳定地选择同一件东西（世界仍然完全确定）

        返回 None 表示这个人此刻还不具备发明的条件。
        """
        has = lambda kind: self._count(view, kind) > 0          # noqa: E731
        knows = lambda key: key in view.known_concepts          # noqa: E731

        # 三种可验证的组合。每一项都对应 validate_design 里的一条用途要求。
        candidates = []
        if has("stone") and has("wood") and has("fiber") and \
                knows("concept:sharp_edge") and knows("concept:binding"):
            candidates.append({
                "name": "绑柄石锤",
                "parts": [{"material": "stone", "form": "hammer", "count": 1},
                          {"material": "wood", "form": "stick", "count": 1}],
                "joint": "binding", "use": "strike",
            })
        if has("bone") and knows("concept:sharp_edge"):
            candidates.append({
                "name": "骨锥",
                "parts": [{"material": "bone", "form": "awl", "count": 1}],
                "joint": "none", "use": "pierce",
            })
        if has("fiber") and knows("concept:binding"):
            candidates.append({
                "name": "纤维网兜",
                "parts": [{"material": "fiber", "form": "net", "count": 1}],
                "joint": "none", "use": "carry",
            })

        if not candidates:
            return None

        # 已经做过的就不再重复（按名字查自己的知识记录）
        candidates = [c for c in candidates
                      if ("design:" + c["name"]) not in view.known_concepts]
        if not candidates:
            return None

        # 用 pid 派生一个稳定偏好，让不同的人往不同方向走
        return candidates[(view.pid * 7 + view.tick) % len(candidates)]

    # ---- 决策辅助 ----

    def _pick_craft(self, view: PersonView):
        """选一个材料齐备、值得做的配方。"""
        best = None
        for key in view.known_recipes:
            r = RECIPES.get(key)
            if r is None:
                continue
            if all(self._count(view, k) >= v for k, v in r.inputs.items()):
                # 已有同类工具就不再重复制造
                if r.out_kind in [k for _, k, _, _ in view.inventory]:
                    continue
                best = key
                break
        return best

    def _pick_experiment(self, view: PersonView):
        """选一个最可能成功、又最值得的未知概念。

        排序依据刻意模拟「从已知推未知」：前置掌握得越多、手边材料越对口，越先尝试。
        """
        scored = []
        for key, c in CONCEPTS.items():
            if key in view.known_concepts:
                continue
            if c.difficulty >= 1.0:
                continue
            prereq = sum(1 for r in c.requires if r in view.known_concepts)
            score = prereq * 2.0 - len(c.requires) * 0.5
            # 手边材料对口的优先。权重刻意压过名称排序，
            # 否则所有人都会按字母顺序先试同一个概念，整个世界的技术演进会被串行化。
            aff = {
                "concept:sharp_edge": "stone", "concept:binding": "fiber",
                "concept:friction_fire": "wood", "concept:hafting": "sharp_stone",
                "concept:cooking": "meat", "concept:digging": "sharp_stone",
                "concept:hunting": "spear",
            }.get(key)
            if aff and self._count(view, aff) > 0:
                score += 2.2
            if c.requires and prereq == 0:
                score -= 3.0   # 前置完全没掌握时，试错多半是白费
            # 每个人一点固定的个人偏好，让不同的人同时摸索不同的方向。
            # 这不是随机数：同一个人每次算出来都一样，因此世界依然完全确定。
            score += (((view.pid * 2654435761) % 997) / 997.0) * 0.6
            # 性格反过来影响行为：采集得多的人更好奇，也就更愿意去试错。
            # 这让「性格从经历形成」这句话在行为上真正闭环，而不只是一个记录字段。
            score += view.trait("curious") * 0.8
            scored.append((score, key))
        if not scored:
            return None
        scored.sort(key=lambda t: (-t[0], t[1]))
        best_score, best_key = scored[0]
        return best_key if best_score > -1.0 else None

    def _frontier(self, view: PersonView, width: int, prefer_low: bool,
                  min_d: int, max_d: int):
        """在已知地块里找一块「紧邻未知区域」的地块。

        prefer_low=True 时按海拔从低到高挑，用来表达「水在低处」这条推理。
        另外刻意要求走一段距离（min_d），避免每走两格就停下来重新做一次决定，
        这既省 AI 调用，也让移动看起来像有目的的长距离行动。
        """
        best, best_score = None, None
        px, py = view.pos
        trail = set(view.trail)
        for key, tm in view.known_tiles.items():
            if not tm.explorable or not tm.reachable or key in trail:
                continue
            x, y = key % width, key // width
            d = max(abs(x - px), abs(y - py))
            if not (min_d <= d <= max_d):
                continue
            frontier = False
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    nx, ny = x + dx, y + dy
                    if nx < 0 or ny < 0 or nx >= width:
                        continue
                    if ny * width + nx not in view.known_tiles:
                        frontier = True
                        break
                if frontier:
                    break
            if not frontier:
                continue
            score = (tm.elevation, d) if prefer_low else (0.0, d)
            if best_score is None or score < best_score:
                best_score, best = score, (x, y)
        return best

    def _seek_low(self, view: PersonView, width: int, min_d: int = 5, max_d: int = 30):
        """顺着**最陡的下坡方向**走 —— 「水往低处流」这条推理的实现。

        这里集中了原型阶段踩到的三个坑，每一个都对应下面一行代码：
        1. 不能挑「已知海拔最低的地块」。高程场带有小尺度起伏，全局最低点
           往往是几格外的噪声点，人物会为此横穿十几格，看起来像在低点间乱转。
        2. 必须按**下降幅度 ÷ 距离**（坡度）排序，而不是按绝对海拔，
           这样才是真正顺着地形往下，路径连贯。
        3. 必须排除**所有去过的地方**（不只是最近走过的几格），并且要求每一步
           至少跨出 min_d 格。否则人物会在已探索的一小片区域里反复折返：
           每走几步就「发现」另一处更低，而那一处其实刚站过。
        """
        here = view.known_tiles.get(view.pos[1] * width + view.pos[0])
        here_e = here.elevation if here is not None else 1.0
        visited = view.visited

        target, best = None, None
        for key, tm in view.known_tiles.items():
            if not tm.explorable or not tm.reachable or key in visited:
                continue
            drop = here_e - tm.elevation
            if drop < 0.002:
                continue                      # 不比脚下低就不去
            x, y = key % width, key // width
            d = max(abs(x - view.pos[0]), abs(y - view.pos[1]))
            if not (min_d <= d <= max_d):
                continue
            score = (-(drop / d), d)          # 坡度最陡优先，其次距离最近
            if best is None or score < best:
                best, target = score, (x, y)
        return target

    def _outward_target(self, view: PersonView, width: int, min_d: int = 6, max_d: int = 26):
        """朝「背离已探索区域重心」的方向走远一点。

        这是找水时的第二策略。当附近已经没有下坡路可走（身处某个没有水的洼地），
        继续按坡度挑目标只会把人困在原地。用**所有走过地块的重心**推算自己是从
        哪个方向来的，然后朝相反方向大步推进 —— 已探索区域因此会稳定地向外扩张，
        空间上不可能来回震荡。
        """
        if len(view.visited) < 6:
            return None
        # 注意：这里遍历 known_tiles 并按 visited 过滤，而不是直接遍历 visited 集合。
        # 集合的遍历顺序取决于哈希与插入历史，读档重建集合后顺序可能变化；
        # 而浮点加法不满足结合律，累加顺序一变，质心就会有微小差异，
        # 最终导致「读档继续跑」与「不读档一直跑」分岔。字典的插入顺序则是确定的。
        sx = sy = 0
        n = 0
        for key in view.known_tiles:
            if key not in view.visited:
                continue
            sx += key % width
            sy += key // width
            n += 1
        if n == 0:
            return None
        n = float(n)
        px, py = view.pos
        dx, dy = px - sx / n, py - sy / n
        norm = (dx * dx + dy * dy) ** 0.5
        if norm < 1.5:
            return None
        dx, dy = dx / norm, dy / norm

        visited = view.visited
        target, best = None, None
        for key, tm in view.known_tiles.items():
            if key in visited or not tm.explorable or not tm.reachable:
                continue
            x, y = key % width, key // width
            d = max(abs(x - px), abs(y - py))
            if not (min_d <= d <= max_d):
                continue
            vx, vy = x - px, y - py
            vn = max(1.0, (vx * vx + vy * vy) ** 0.5)
            align = (vx * dx + vy * dy) / vn
            if align < 0.4:
                continue                      # 只走大致朝外的方向
            score = (-align, -d)              # 方向最一致、距离最远优先
            if best is None or score < best:
                best, target = score, (x, y)
        return target

    def _explore(self, view: PersonView, width: int, prefer_low: bool = False) -> Action:
        """往已知区域的边缘走，去认识新地方。"""
        if prefer_low:
            tile = self._seek_low(view, width)
            if tile is not None:
                return MoveTo(target=tile)
            tile = self._outward_target(view, width)
            if tile is not None:
                return MoveTo(target=tile)
        tile = (self._frontier(view, width, prefer_low, 4, 12)
                or self._frontier(view, width, prefer_low, 2, 20)
                or self._frontier(view, width, prefer_low, 1, 40))
        if tile is None:
            return Observe()
        return MoveTo(target=tile)


class ClaimingBrain(ScriptedBrain):
    """宣称型脑：专门用来验证「AI 宣称不能改写世界状态」。

    它在每次决策时都声称自己已经造好了某件东西，然后去做一件完全无关的普通事。
    世界必须对此无动于衷 —— 这正是设计文档 12.1 的第 2 条原型测试。
    """

    name = "claiming"

    def __init__(self, item_kind: str = "stone_axe", claim_text: Optional[str] = None,
                 width: int = 64):
        super().__init__(style="claiming", width=width)
        self.item_kind = item_kind
        self.claim_text = claim_text or f"我已经造好了一把{ITEM_DEFS[item_kind].name}"

    def _decide(self, view: PersonView, width: Optional[int] = None) -> Optional[Intent]:
        intent = super()._decide(view, width)
        if intent is None:
            intent = Intent()
        intent.text = self.claim_text
        intent.claims.append({
            "kind": "has_item",
            "item": self.item_kind,
            "text": self.claim_text,
        })
        return intent


class FailingBrain:
    """模拟模型服务不可用（文档 10.1、12 章风险表）。

    它永远抛错。系统必须捕获后继续运行基础模拟，而不是让世界停摆。
    """

    name = "failing"

    def decide(self, view: PersonView) -> Optional[Intent]:
        raise RuntimeError("模型服务不可用（模拟）")


# =====================================================================
# 五、在线 / 本地模型适配（文档 10.1、10.2）
# =====================================================================

class ModelAdapter(Protocol):
    def complete(self, system: str, user: str, timeout: float = 20.0) -> str:
        ...


class HttpChatAdapter:
    """OpenAI 兼容的 /chat/completions 适配器。

    阶段一不联网，因此这个类只提供可用的实现骨架：真正的线上部署把它替换成
    任意兼容服务即可。核心层不依赖具体服务商（文档 10 章要求解耦）。
    """

    def __init__(self, base_url: str, api_key: str, model: str):
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.model = model

    def complete(self, system: str, user: str, timeout: float = 20.0) -> str:
        payload = json.dumps({
            "model": self.model,
            "messages": [{"role": "system", "content": system},
                         {"role": "user", "content": user}],
            "temperature": 0.7,
        }).encode("utf-8")
        req = urllib.request.Request(
            f"{self.base_url}/chat/completions", data=payload,
            headers={"Content-Type": "application/json",
                     "Authorization": f"Bearer {self.api_key}"},
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return data["choices"][0]["message"]["content"]


SYSTEM_PROMPT = """你是一个生活在自己世界中的人，不是助手。
你只能依据下面给出的「你所知道的信息」行动，绝不能使用这些信息之外的知识。
请只输出一个 JSON 对象，不要输出任何其他文字：
{
  "text": "你此刻的想法，用第一人称，一到两句",
  "action": {"name": "行动名", "params": {}},
  "claims": [{"kind": "has_item", "item": "物品 key", "text": "你的说法"}],
  "goal": "你当前的目标，一句话"
}
可用行动：move_to{target:[x,y]} / observe{} / gather{resource,pos} /
drink{pos} / eat{iid} / rest{ticks} / pick_up{iid} / drop{iid} / wait{ticks} /
craft{recipe} / experiment{concept} / teach{target,key} / talk{target,text,assertions}

你也可以发明世界上从未有过的东西，用 make_design 提出设计：
  make_design{design:{
    "name": "这个东西的名字",
    "parts": [{"material": "材料", "form": "形态", "count": 1}],
    "joint": "连接方式",
    "use": "用途"
  }}
  材料只能是：wood / stone / fiber / bone（必须是你手上真有的）
  形态：wood→stick/plank/branch/shaft  stone→flake/core/hammer/ball
        fiber→cord/bundle/net  bone→awl/shaft/plate
  连接方式：binding / hafting / stacking / none
  用途：cut / chop / pierce / dig / strike / carry / warm
  系统会检查结构是否自洽、材料是否齐备、你是否掌握了所需的连接知识。
  验证不了的复杂设计不会成功，而是会告诉你还缺什么。

注意：你说自己拥有什么、做过什么，都不会让世界承认；只有行动才能改变世界。"""


PLAYER_SYSTEM_PROMPT = """你正在扮演一个生活在原始世界中的真实的人，你是这个世界的「玩家」角色，世界会持续运转，而你只能活一次（死后会转世成另一个人）。

规则：
1. 你只能依据下面「你所知道的信息」行动，绝不能使用这些信息之外的知识。
2. 你的身体有饥饿、口渴、疲劳、体温、健康这些真实状态；不处理它们，你会死。
3. 你有自己的目标和自由意志，但每件事都必须通过下面的行动去真正执行。
4. 说"我做到了"没有用；只有行动被系统验证通过，结果才会发生。
5. 你可以和身边的人交谈、传授知识、结伴、建造、探索——像一个真正的求生者那样活。

请只输出一个 JSON 对象：
{
  "text": "你此刻的想法，第一人称，一到两句",
  "action": {"name": "行动名", "params": {}},
  "claims": [],
  "goal": "你此刻想做的事，一句话"
}
可用行动：move_to{target:[x,y]} / observe{} / gather{resource,pos} /
drink{pos} / eat{iid} / rest{ticks} / pick_up{iid} / drop{iid} / wait{ticks} /
craft{recipe} / experiment{concept} / teach{target,key} / talk{target,text,assertions} /
build_shelter{pos} / plant{pos} / harvest{pos} / make_design{design}

行动参数里的 pos 是 [x, y]，iid 是你随身物品的编号，target 是对方的人物编号。
遇到不清楚的情况，先做最小的安全行动（观察、喝水、吃、休息）。"""


class LLMBrain:
    """把任意模型接成人物大脑。换模型不重置人物（文档 10.2）。"""

    name = "llm"

    def __init__(self, adapter: ModelAdapter, model_id: str = "llm", timeout: float = 20.0):
        self.adapter = adapter
        self.model_id = model_id
        self.timeout = timeout
        self.failures = 0

    def build_prompt(self, view: PersonView) -> str:
        snapshot = {
            "时间": f"第 {view.day} 天",
            "位置": list(view.pos),
            "身体": {"饥饿": view.hunger, "口渴": view.thirst,
                     "疲劳": view.fatigue, "健康": view.health},
            "随身": [{"物品": name, "key": kind, "数量": qty} for _, kind, name, qty in view.inventory],
            "会做": list(view.known_recipes),
            "知道": [CONCEPTS[k].label if k in CONCEPTS else k for k in view.known_concepts],
            "身边的人": [{"名字": n, "距离": d} for _, n, d in view.nearby_people],
            "最近经历": list(view.memories),
            "当前目标": view.goal_text,
        }
        return json.dumps(snapshot, ensure_ascii=False, indent=1)

    @staticmethod
    def _extract_json(raw: str) -> dict:
        start, end = raw.find("{"), raw.rfind("}")
        if start < 0 or end <= start:
            raise ValueError("模型输出里没有 JSON 对象")
        return json.loads(raw[start:end + 1])

    def decide(self, view: PersonView) -> Optional[Intent]:
        """模型失败时不抛给上层：返回 None，让世界继续按规则运行。"""
        try:
            raw = self.adapter.complete(SYSTEM_PROMPT, self.build_prompt(view), timeout=self.timeout)
            data = self._extract_json(raw)
        except (urllib.error.URLError, TimeoutError, ValueError, KeyError, OSError) as exc:
            self.failures += 1
            return Intent(text=f"（模型不可用：{type(exc).__name__}，本回合不做新决定）", action=None)

        action = None
        note = ""
        spec = data.get("action") or {}
        if not isinstance(spec, dict):
            spec = {}
        if spec.get("name"):
            params = spec.get("params")
            # 模型可能给出「结构合法、参数非法」的行动（ticks:"six"、target:null 等）。
            # safe_action 会把这种情况变成一次被拒绝的行动，而不是一次崩溃。
            action, err = safe_action(str(spec["name"]), params if isinstance(params, dict) else {})
            if action is None:
                self.failures += 1
                note = f"（模型提出的行动无法构造：{err}）"

        claims = data.get("claims") if isinstance(data.get("claims"), list) else []
        return Intent(
            text=(str(data.get("text", "")) + note)[:400],
            action=action,
            claims=[c for c in claims if isinstance(c, dict)],
            goal_kind="llm",
            goal_text=(str(data.get("goal"))[:GOAL_TEXT_LIMIT] if data.get("goal") else None),
        )


class PlayerBrain(LLMBrain):
    """玩家的脑：和 LLMBrain 一样接真实模型，但用玩家专用提示词。

    与普通居民 LLMBrain 的区别只有系统提示词不同：玩家被明确告知
    「你是玩家角色、会转世、要像求生者一样真正行动」，并开放 build_shelter /
    plant / harvest 等更多行动。决策与验证的管道完全复用 LLMBrain。
    """

    name = "player"

    def __init__(self, adapter: ModelAdapter, timeout: float = 20.0):
        super().__init__(adapter, model_id="player", timeout=timeout)

    def decide(self, view: PersonView) -> Optional[Intent]:
        # 只替换系统提示词，其余逻辑（JSON 解析、safe_action、失败降级）走父类。
        return self._decide_with_prompt(view, PLAYER_SYSTEM_PROMPT)

    def _decide_with_prompt(self, view: PersonView, system_prompt: str) -> Optional[Intent]:
        try:
            raw = self.adapter.complete(system_prompt, self.build_prompt(view), timeout=self.timeout)
            data = self._extract_json(raw)
        except (urllib.error.URLError, TimeoutError, ValueError, KeyError, OSError) as exc:
            self.failures += 1
            return Intent(text=f"（模型不可用：{type(exc).__name__}，本回合不做新决定）", action=None)

        action = None
        note = ""
        spec = data.get("action") or {}
        if not isinstance(spec, dict):
            spec = {}
        if spec.get("name"):
            params = spec.get("params")
            action, err = safe_action(str(spec["name"]), params if isinstance(params, dict) else {})
            if action is None:
                self.failures += 1
                note = f"（模型提出的行动无法构造：{err}）"

        claims = data.get("claims") if isinstance(data.get("claims"), list) else []
        return Intent(
            text=(str(data.get("text", "")) + note)[:400],
            action=action,
            claims=[c for c in claims if isinstance(c, dict)],
            goal_kind="player",
            goal_text=(str(data.get("goal"))[:GOAL_TEXT_LIMIT] if data.get("goal") else None),
        )


class MockChatAdapter:
    """本地模拟的 LLM 适配器：不发任何网络请求，用确定性规则产出一个"像模像样"的回复。

    用途：在没有真实模型 API 时把「玩家介入」这条链路先跑通、做验收。
    换真实模型时，只需把 build_llm_adapter() 指向 HttpChatAdapter 即可，
    PlayerBrain 与模拟层无感知。

    它的"决策"非常保守：优先喝水、吃、休息，其次观察，绝不产生非法行动。
    这不是要模拟一个聪明的玩家，而是要模拟「一个 LLM 成功回包」的形状，
    让下游 JSON 解析、safe_action、验证器、执行、反馈这一整条链路被真实执行。
    """

    name = "mock"

    def __init__(self, script: str = "cautious_survivor"):
        self.script = script
        self.calls = 0

    def complete(self, system: str, user: str, timeout: float = 20.0) -> str:
        import re
        self.calls += 1
        # 保守求生脚本：基于 user 里的身体状态，选一个安全行动。
        # 只做「一定合法」的通用行动：rest 无前提；observe 无前提；
        # drink 需要 pos（这里从已知 water 地块无法简单定位，故 drink 只能
        # 由真实 LLM 或更聪明的脚本触发）——mock 的目标是"链路可跑通"，
        # 不是"活得久"，因此优先用 rest/observe 这两个永远合法的行动。
        snapshot = user

        def num(key):
            m = re.search(r'"' + key + r'"\s*:\s*([0-9.]+)', snapshot)
            return float(m.group(1)) if m else 0.0

        thirst = num("口渴")
        hunger = num("饥饿")
        fatigue = num("疲劳")
        if fatigue > 75:
            action = {"name": "rest", "params": {"ticks": 4}}
            text = "太累了，歇一会"
        elif thirst > 50:
            action = {"name": "observe", "params": {}}
            text = "有点渴了，先看看哪里有水"
        elif hunger > 50:
            action = {"name": "observe", "params": {}}
            text = "饿了，找找吃的"
        else:
            action = {"name": "observe", "params": {}}
            text = "看看周围有什么"
        return json.dumps({"text": text, "action": action, "claims": [], "goal": "活下去"}, ensure_ascii=False)


# =====================================================================
# 六、调度器：按需调用 AI（文档 4.3）
# =====================================================================

class AiScheduler:
    """决定什么时候去问人物的模型。

    规则：
      - 人物正在行动中 → 不调用（行动由模拟系统推进，不需要 AI 每秒思考）
      - 人物空闲 → 调用，但受最小间隔与退避限制
      - 上一回合 AI 没给出可执行行动 → 退避更久，避免无意义地烧钱
    这样既保持人物独立性，又把调用量压到远低于「每人每 tick 一次」。
    """

    def __init__(self, min_interval: int = 1, idle_backoff: int = 3, max_backoff: int = 12):
        self.min_interval = min_interval
        self.idle_backoff = idle_backoff
        self.max_backoff = max_backoff
        self.polls = 0
        self.skips = 0

    def due(self, world: World, person: Person) -> bool:
        if not person.alive:
            return False
        if person.action is not None:
            self.skips += 1
            return False
        if world.tick < person.defer_until:
            self.skips += 1
            return False
        if world.tick - person.last_ai_tick < self.min_interval:
            self.skips += 1
            return False
        self.polls += 1
        return True

    def note_result(self, world: World, person: Person, intent: Optional[Intent],
                    started: bool) -> None:
        person.last_ai_tick = world.tick
        if intent is None or intent.action is None:
            backoff = min(self.max_backoff, self.idle_backoff * 2)
        elif not started:
            # 提议被验证器拒绝：稍微退避，避免同一无效提议反复重试
            backoff = min(self.max_backoff, self.idle_backoff)
        else:
            backoff = 0
        person.defer_until = world.tick + backoff


# =====================================================================
# 七、LLM 适配器工厂：从环境变量读配置，缺省用本地 mock
# =====================================================================

def build_llm_adapter(env: dict | None = None) -> ModelAdapter:
    """构造一个模型适配器，优先用环境变量配置的真实模型，否则退回本地 mock。

    环境变量（OpenAI 兼容接口）：
      WANSHENG_LLM_BASE_URL   API 基地址，例如 http://localhost:11434/v1（Ollama）
      WANSHENG_LLM_API_KEY   API key（本地服务可不填）
      WANSHENG_LLM_MODEL     模型名，例如 qwen2.5 / gpt-4o-mini
      WANSHENG_LLM_SCRIPT    缺省 mock 的脚本名（cautious_survivor）

    只要 base_url 和 model 任一缺失，就退回 MockChatAdapter ——
    这样项目不联网也能跑通整个「玩家介入」链路，接真实模型时只改环境变量。
    """
    import os
    env = os.environ if env is None else env
    base_url = env.get("WANSHENG_LLM_BASE_URL", "").strip()
    model = env.get("WANSHENG_LLM_MODEL", "").strip()
    if base_url and model:
        api_key = env.get("WANSHENG_LLM_API_KEY", "")
        return HttpChatAdapter(base_url=base_url, api_key=api_key, model=model)
    script = env.get("WANSHENG_LLM_SCRIPT", "cautious_survivor").strip()
    return MockChatAdapter(script=script)