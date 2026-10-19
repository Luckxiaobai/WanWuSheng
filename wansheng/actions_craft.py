# -*- coding: utf-8 -*-
"""创造闭环：配方制造、试错发现、新物品设计验证。

对应设计文档：
- 5.3 新物品与新技术：新物品由 AI 提出设计，基于通用材料、形状、连接方式、
  重量、耐久性和用途等属性进行验证；无法验证的复杂设计返回「需要更多材料或步骤」，
  不得直接判成功。
- 3.2「AI 模型可能在训练过程中接触过现实世界的知识，因此不能仅依赖提示词禁止它
  『知道』某项技术。」→ 本模块用**知识门控**实现：配方里的概念没掌握，验证器直接拒绝，
  模型在提示词外的现实知识无法绕过这一层。
- 6.2 知识传播与独立发明：一项技术已存在不代表所有人都知道它；
  知道技术也不代表已经具备材料、工具和执行能力。三层条件在这里被分别检查。
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Optional

from .actions import Action, Outcome, Verdict, register
from .actions_basic import INVENTORY_LIMIT
from .model import (
    CONCEPTS, ITEM_DEFS, JOINT_CONCEPTS, MATERIAL_FORMS, MAX_DESIGN_PARTS, RECIPES,
    FORM_LABELS, USE_LABELS, USE_REQUIREMENTS, Person,
)
from .world import World, memory_of

# 用途 → 成品提供的工具角色
USE_TOOL_ROLE = {
    "cut": "cut", "chop": "chop", "pierce": "pierce", "dig": "dig",
    "strike": None, "carry": None, "warm": None,
}

# 试错时，材料环境对成功率的影响：概念 → (需要的材料, 有材料时的倍率)
EXPERIMENT_AFFINITY: dict[str, tuple[tuple[str, ...], float]] = {
    "concept:sharp_edge": (("stone",), 1.35),
    "concept:binding": (("fiber",), 1.35),
    "concept:friction_fire": (("wood", "stick"), 1.40),
    "concept:hafting": (("sharp_stone", "stick"), 1.50),
    "concept:cooking": (("meat",), 1.30),
    "concept:digging": (("sharp_stone",), 1.30),
    "concept:hunting": (("spear",), 1.45),
}


# =====================================================================
# 配方制造
# =====================================================================

@register
@dataclass
class Craft(Action):
    """按已知配方制造物品。

    三层条件被分别检查，对应文档 6.2 的三句话：
      1. 知道技术      → concepts 必须已在 person.knowledge 中，否则 REJECT
      2. 具备材料工具  → inputs / tools 不足则 NEED_MORE
      3. 具备执行能力  → 体力、成功率在结算时体现
    """
    NAME = "craft"
    LABEL = "制作"

    recipe: str = "recipe:sharp_stone"

    def _def(self):
        return RECIPES.get(self.recipe)

    def describe(self) -> str:
        r = self._def()
        return f"制作{r.name}" if r else f"制作（未知配方 {self.recipe}）"

    def check(self, world: World, person: Person) -> Verdict:
        r = self._def()
        if r is None:
            return Verdict.deny(f"没有「{self.recipe}」这项工艺", ["known_recipe"])

        # 第 1 层：知识门控。这是防止模型把训练里的现实知识直接变成游戏内成果的关键。
        missing = [c for c in r.concepts if not person.knows(c)]
        if missing:
            labels = "、".join(CONCEPTS[c].label if c in CONCEPTS else c for c in missing)
            return Verdict.deny(
                f"{person.name} 尚未掌握：{labels}",
                ["knowledge"], hint="可以通过 experiment 试错，或向已掌握的人学习")

        # 第 2 层：材料与工具
        lack = [f"{k}×{v - world.count_held(person, k)}"
                for k, v in r.inputs.items() if world.count_held(person, k) < v]
        lack_tools = [t for t in r.tools if world.find_tool(person, t) is None]
        if lack or lack_tools:
            return Verdict.need_more(
                f"材料或工具不足：{'、'.join(lack + [f'工具:{t}' for t in lack_tools])}",
                ["materials"] + ["tools"] * bool(lack_tools))

        # 第 3 层：执行能力
        if person.fatigue > 90:
            return Verdict.deny(f"{person.name} 太疲惫，无法进行精细制作", ["fatigue"])
        if person.health < 20:
            return Verdict.deny(f"{person.name} 身体太虚弱", ["health"])
        # 背包空间。原型之前只在 Gather / PickUp 检查上限，Craft 不检查，
        # 于是同一世界里出现了两套不一致的规则（采集会因背包满被拒，制作不会）。
        if len(person.inventory) >= INVENTORY_LIMIT and \
                not any(it.kind == r.out_kind for it in world.held_items(person)):
            return Verdict.deny("随身物品已满，做出来也没地方放", ["inventory_space"])
        return Verdict.accept(f"可以制作 {r.name}")

    def duration(self, world: World, person: Person) -> int:
        r = self._def()
        return max(1, r.work if r else 3)

    def complete(self, world: World, person: Person) -> Outcome:
        r = self._def()
        if r is None:
            return Outcome(False, "配方不存在")

        for kind, qty in r.inputs.items():
            world.consume_held(person, kind, qty)

        # 练习会积累手艺：经历塑造能力，而不是预设标签（文档 2 章）
        skill = float(person.traits.get("craft_skill", 0.0))
        chance = min(0.95, r.base_success + skill * 0.30)
        success = world.rng.stream(f"craft/{r.key}").chance(chance)

        person.traits["craft_skill"] = min(1.0, skill + 0.012)

        if not success:
            # 文档 4.4：失败不自动等于人物愚笨，失败原因可能是材料不合适、身体受限或计划错误。
            reasons = ["材料不够顺手", "手法不稳", "力气没使对", "石料纹理不合"]
            why = world.rng.stream("craft/failreason").choice(reasons)
            memory_of(world, person, "result",
                      f"尝试{r.name}失败（{why}）", importance=0.45, tags={"failed": r.key})
            return Outcome(False, f"{r.name}没有做成，材料报废了", partial=True,
                           log=[f"原因：{why}", f"成功率 {chance:.0%}"])

        item = world.spawn_item(r.out_kind, holder=person.pid, qty=r.out_qty,
                                quality=round(0.6 + 0.4 * skill + 0.2 * world.rng.stream("craft/quality").random(), 3),
                                created_by=person.pid)
        # 首次做出某物是客观历史事件，也是人物可传播的新知识
        first = not any(ev.kind == "first_craft" and ev.text.endswith(r.name) for ev in world.events)
        if first:
            world.add_event("first_craft", f"{person.name} 首次制作出{r.name}",
                            actors=[person.pid], pos=person.pos, importance=0.85)
        world.add_event("craft", f"{person.name} 制作出{r.name}", actors=[person.pid],
                        pos=person.pos, importance=0.3)
        memory_of(world, person, "result", f"成功制作出{item.name}", importance=0.6,
                  tags={"crafted": r.out_kind})
        return Outcome(True, f"制作出 {item.name}", log=[f"成功率 {chance:.0%}", f"手艺 +{0.012:.3f}"])


# =====================================================================
# 试错发现（知识只能这样或通过交流获得）
# =====================================================================

@register
@dataclass
class Experiment(Action):
    """通过试错尝试领悟一个概念。

    文档 3.2 要求游戏不能假定人物天生知道现实世界的技术。
    因此一切文明知识都必须经由本行动或社会学习进入人物认知。
    成功率取决于：概念难度 × 前置概念掌握度 × 手边材料是否对口。
    """
    NAME = "experiment"
    LABEL = "试错"

    concept: str = "concept:sharp_edge"

    def describe(self) -> str:
        c = CONCEPTS.get(self.concept)
        return f"摸索「{c.label if c else self.concept}」"

    def check(self, world: World, person: Person) -> Verdict:
        c = CONCEPTS.get(self.concept)
        if c is None:
            return Verdict.deny(f"「{self.concept}」不是可以摸索的东西", ["valid_concept"])
        if person.knows(self.concept):
            return Verdict.deny(f"{person.name} 已经知道「{c.label}」了", ["not_known"])
        if person.fatigue > 85:
            return Verdict.deny(f"{person.name} 太疲惫，无法专注摸索", ["fatigue"])
        if person.health < 25:
            return Verdict.deny(f"{person.name} 身体太虚弱", ["health"])
        return Verdict.accept()

    def duration(self, world: World, person: Person) -> int:
        c = CONCEPTS.get(self.concept)
        return 3 if (c and c.requires) else 4

    def _affinity(self, world: World, person: Person) -> tuple[float, str]:
        need, mult = EXPERIMENT_AFFINITY.get(self.concept, ((), 1.0))
        if not need:
            return 1.0, ""
        have = [k for k in need if world.count_held(person, k) > 0]
        # 身边地上有也算
        for k in need:
            if k not in have and world.items_at(person.pos[0], person.pos[1], radius=1):
                if any(it.kind == k for it in world.items_at(person.pos[0], person.pos[1], radius=1)):
                    have.append(k)
        if len(have) == len(need):
            return mult, "手边的材料正好用得上"
        if have:
            return 1.0, "材料不太齐"
        return 0.45, "手边没有合适的材料"

    def complete(self, world: World, person: Person) -> Outcome:
        c = CONCEPTS[self.concept]
        affinity, note = self._affinity(world, person)
        prereq_known = sum(1 for r in c.requires if person.knows(r))
        prereq_factor = 1.0 if not c.requires else (0.25 + 0.75 * prereq_known / len(c.requires))
        chance = max(0.01, min(0.9, c.difficulty * affinity * prereq_factor))

        if world.rng.stream(f"experiment/{self.concept}").chance(chance):
            world.add_knowledge(person, self.concept, source="experiment")
            world.add_event("discovery", f"{person.name} 领悟了「{c.label}」",
                            actors=[person.pid], pos=person.pos, importance=0.9)
            memory_of(world, person, "result", f"我想通了：{c.label}", importance=0.9,
                      tags={"discovered": self.concept})
            return Outcome(True, f"领悟了「{c.label}」", log=[f"成功率 {chance:.0%}", note])

        guesses = ["也许方向不对", "差一点就成了", "好像还需要别的东西", "这次没成，但有点感觉了"]
        why = world.rng.stream("experiment/fail").choice(guesses)
        memory_of(world, person, "result", f"试着弄明白「{c.label}」，{why}",
                  importance=0.35, tags={"failed": self.concept})
        return Outcome(False, f"还没有弄明白「{c.label}」", partial=True,
                       log=[f"成功率 {chance:.0%}", note])


# =====================================================================
# 新物品设计验证（文档 5.3）
# =====================================================================

def _has_part(design: dict, materials: tuple[str, ...], forms: tuple[str, ...]) -> bool:
    for part in design.get("parts", []):
        if part.get("material") in materials and part.get("form") in forms:
            return True
    return False


def validate_design(world: World, person: Person, design: dict) -> Verdict:
    """用通用属性体系验证一个从未被开发者设计过的物品。

    这里刻意不判断「这个物品像不像真实世界存在的东西」，只判断结构是否自洽、
    材料是否具备、所需的连接与用途知识是否掌握。这样既允许涌现新创造，
    又能保证不会凭一句话凭空产生物品。
    """
    if not isinstance(design, dict):
        return Verdict.deny("设计必须是一个结构化描述", ["structure"])

    name = str(design.get("name", "")).strip()[:64]
    parts = design.get("parts")
    joint = design.get("joint", "none")
    use = design.get("use")

    if not name:
        return Verdict.deny("设计缺少名称", ["name"])
    if not isinstance(parts, list) or not parts:
        return Verdict.deny("设计没有任何部件", ["parts"])
    if len(parts) > MAX_DESIGN_PARTS:
        # 文档 5.3：当前规则无法验证的复杂设计，返回需要更详细的验证，而不是判成功。
        return Verdict.need_more(
            f"当前验证规则最多处理 {MAX_DESIGN_PARTS} 个部件，这个设计有 {len(parts)} 个",
            ["rule_coverage"], hint="需要更详细的验证规则或分步制作")
    if use not in USE_REQUIREMENTS:
        return Verdict.deny(f"「{use}」不是已知的用途类别", ["use"],
                            hint="可用用途：" + "、".join(USE_LABELS))

    # ---- 部件：材料与形态必须匹配 ----
    for i, part in enumerate(parts):
        if not isinstance(part, dict):
            return Verdict.deny(f"第 {i + 1} 个部件不是结构化描述", ["parts"])
        mat = part.get("material")
        form = part.get("form")
        count = part.get("count", 1)
        if not isinstance(count, int) or isinstance(count, bool) or count < 1 or count > 5:
            return Verdict.deny(f"第 {i + 1} 个部件的数量必须是 1~5 的整数", ["parts"],
                                hint=f"收到 {count!r}")
        if mat not in MATERIAL_FORMS:
            return Verdict.deny(f"第 {i + 1} 个部件的材料「{mat}」不认识", ["material"])
        if form not in MATERIAL_FORMS[mat]:
            allowed = "、".join(FORM_LABELS.get(f, f) for f in MATERIAL_FORMS[mat])
            return Verdict.deny(
                f"{mat} 不能被做成「{FORM_LABELS.get(form, form)}」",
                ["form"], hint=f"{mat} 可用的形态：{allowed}")

    # ---- 连接方式需要对应知识 ----
    if joint not in JOINT_CONCEPTS:
        return Verdict.deny(f"连接方式「{joint}」不认识", ["joint"],
                            hint="可用连接：" + "、".join(JOINT_CONCEPTS))
    joint_concept = JOINT_CONCEPTS[joint]
    if joint_concept and not person.knows(joint_concept):
        return Verdict.deny(
            f"{person.name} 还不知道怎么用「{joint}」把这些部件连起来",
            ["knowledge"], hint=f"需要先掌握「{CONCEPTS[joint_concept].label}」")

    # ---- 用途与结构必须匹配 ----
    for req in USE_REQUIREMENTS[use]:
        if req == "edge" and not _has_part(design, ("stone", "bone"), ("flake", "awl")):
            return Verdict.deny("这个设计没有可用的刃口，无法" + USE_LABELS[use], ["structure"])
        if req == "point" and not _has_part(design, ("stone", "bone", "wood"), ("flake", "awl", "stick", "shaft")):
            return Verdict.deny("这个设计没有尖端，无法" + USE_LABELS[use], ["structure"])
        if req == "handle" and not _has_part(design, ("wood",), ("stick", "shaft", "branch", "plank")):
            return Verdict.deny("要砍伐需要握柄，这个设计只有刃口", ["structure"])
        if req == "mass" and not _has_part(design, ("stone",), ("core", "hammer", "ball")):
            return Verdict.deny("敲击需要足够重实的部件", ["structure"])
        if req == "container" and not _has_part(design, ("fiber", "hide"), ("cord", "net", "sheet")):
            return Verdict.deny("盛装需要能兜住东西的结构", ["structure"])
        if req == "fire" and not person.knows("concept:friction_fire"):
            return Verdict.deny(f"{person.name} 还不知道怎么生火", ["knowledge"])

    # ---- 材料必须在手上 ----
    need: dict[str, int] = {}
    for part in parts:
        mat = str(part.get("material"))
        need[mat] = need.get(mat, 0) + int(part.get("count", 1))
    lack = [f"{k}×{v - world.count_held(person, k)}" for k, v in need.items()
            if world.count_held(person, k) < v]
    if lack:
        return Verdict.need_more("材料不足：" + "、".join(lack), ["materials"])

    # 背包空间：与 Gather / Craft 保持同一套规则
    if len(person.inventory) >= INVENTORY_LIMIT:
        return Verdict.deny("随身物品已满，做出来也没地方放", ["inventory_space"])

    return Verdict.accept(f"设计「{name}」结构自洽，材料齐备")


@register
@dataclass
class MakeDesign(Action):
    """制作 AI 自己提出的新物品。"""
    NAME = "make_design"
    LABEL = "制作新设计"

    design: dict = field(default_factory=dict)

    def describe(self) -> str:
        return f"制作「{self.design.get('name', '未命名设计')}」"

    def check(self, world: World, person: Person) -> Verdict:
        return validate_design(world, person, self.design)

    def duration(self, world: World, person: Person) -> int:
        return 2 + 2 * len(self.design.get("parts", []))

    def complete(self, world: World, person: Person) -> Outcome:
        v = validate_design(world, person, self.design)
        if not v.ok:
            return Outcome(False, v.reason)

        parts = self.design["parts"]
        use = str(self.design["use"])
        for part in parts:
            world.consume_held(person, str(part["material"]), int(part.get("count", 1)))

        mass = 0.0
        for part in parts:
            d = ITEM_DEFS.get(str(part["material"]))
            mass += (d.mass if d else 1.0) * int(part.get("count", 1))
        durability = max(8.0, mass * 12.0)

        skill = float(person.traits.get("craft_skill", 0.0))
        chance = min(0.92, 0.45 + skill * 0.35 + 0.10 * len(parts))
        if not world.rng.stream("design/attempt").chance(chance):
            person.traits["craft_skill"] = min(1.0, skill + 0.01)
            memory_of(world, person, "result",
                      f"试着做出「{self.design['name']}」但没有成功", importance=0.5)
            return Outcome(False, f"「{self.design['name']}」没做出来", partial=True,
                           log=[f"成功率 {chance:.0%}"])

        props = {
            "name": str(self.design["name"]),
            "parts": parts,
            "joint": self.design.get("joint", "none"),
            "use": use,
            "category": "tool" if USE_TOOL_ROLE.get(use) else "fixture" if use == "warm" else "material",
            "tool_role": USE_TOOL_ROLE.get(use),
            "durability": durability,
            "mass": mass,
            "invented_by": person.pid,
        }
        item = world.spawn_item("designed", holder=person.pid, quality=round(0.5 + 0.5 * skill, 3),
                                props=props, created_by=person.pid)

        # 发明进入个人知识与客观历史；文档 6.2：技术不会自动传播给别人。
        key = "design:" + str(self.design["name"])
        world.add_knowledge(person, key, source="experiment")
        person.knowledge[key].label = str(self.design["name"])
        world.add_event("invention", f"{person.name} 发明了「{item.name}」（用途：{USE_LABELS[use]}）",
                        actors=[person.pid], pos=person.pos, importance=1.0)
        memory_of(world, person, "result", f"我做成了「{item.name}」", importance=1.0)
        person.traits["craft_skill"] = min(1.0, skill + 0.02)
        return Outcome(True, f"做成了「{item.name}」",
                       log=[f"部件 {len(parts)} 个", f"连接方式 {self.design.get('joint')}",
                            f"用途 {USE_LABELS[use]}", f"耐久 {durability:.0f}"])