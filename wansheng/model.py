# -*- coding: utf-8 -*-
"""核心数据模型：人物、物品、记忆、知识、信念、事件、配方。

对应设计文档：
- 4.2 人物状态与 AI 思考分工：本模块只存客观状态与主观认知，不含行为逻辑。
- 6.1 四层数据分离：个人记忆 / 目标与计划 / 客观历史 / 世界遗留物。
- 3.2 人物认知与地图信息：known_tiles 是人物自己的地理知识，不是全局地图。

关键设计约束
------------
世界状态是唯一真相源。AI 的自由表达永远不能写进本模块的结构里；
它只能产生 Intent（见 ai.py），再由行动验证器决定世界是否改变。
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Optional

BODY_MAX = 100.0

# AI 自由表达进入持久结构时的长度上限。
# 文档允许 AI 自由表达，但没有理由允许它把任意大小的字符串塞进存档；
# 对抗性复核曾用一条 200000 字符的宣称把存档撑大。
CLAIM_TEXT_LIMIT = 500
GOAL_TEXT_LIMIT = 200


# =====================================================================
# 一、物品定义：世界中的物理实体，有生命周期（文档 6.1 第 4 层）
# =====================================================================

@dataclass(frozen=True)
class ItemDef:
    kind: str
    name: str
    category: str            # food / drink / material / tool / fixture
    stackable: bool = True
    max_stack: int = 20
    nutrition: float = 0.0   # 食用后降低的饥饿值
    hydration: float = 0.0   # 饮用后降低的口渴值
    tool_role: Optional[str] = None   # cut / chop / pierce / dig
    durability: float = 0.0
    mass: float = 1.0
    decay_per_day: float = 0.0        # 食物腐坏；0 表示不腐坏


ITEM_DEFS: dict[str, ItemDef] = {
    d.kind: d
    for d in [
        ItemDef("berry", "浆果", "food", nutrition=16, mass=0.2, decay_per_day=4.0),
        ItemDef("meat", "生肉", "food", nutrition=30, mass=1.5, decay_per_day=12.0),
        ItemDef("cooked_meat", "熟肉", "food", nutrition=52, mass=1.2, decay_per_day=6.0),
        ItemDef("wood", "木料", "material", mass=3.0),
        ItemDef("stone", "石块", "material", mass=4.0),
        ItemDef("fiber", "纤维", "material", mass=0.3),
        ItemDef("bone", "骨料", "material", mass=1.2),
        ItemDef("sharp_stone", "锐石片", "material", mass=0.8),
        ItemDef("stick", "木棍", "material", mass=1.0),
        ItemDef("stone_knife", "石刀", "tool", stackable=False, tool_role="cut", durability=60.0),
        ItemDef("stone_axe", "石斧", "tool", stackable=False, tool_role="chop", durability=90.0),
        ItemDef("spear", "木矛", "tool", stackable=False, tool_role="pierce", durability=70.0),
        ItemDef("campfire", "火堆", "fixture", stackable=False, durability=18.0),
    ]
}


# =====================================================================
# 二、知识：游戏内知识必须通过经历获得（文档 3.2、5.3、6.2）
# =====================================================================
# 概念是「可被独立发现并传播的最小知识单元」。人物出生时几乎一无所有，
# 一切都需要 experiment（试错）或 talk（传授）获得。
# requires 表达前置依赖：不掌握前置时，试错成功率大幅下降。

@dataclass(frozen=True)
class Concept:
    key: str
    label: str
    requires: tuple[str, ...] = ()
    domain: str = "craft"        # craft / nature / social
    difficulty: float = 0.30     # 单次试错的基础成功率


CONCEPTS: dict[str, Concept] = {
    c.key: c
    for c in [
        # 本能级：不视为「已掌握的文明知识」，只是生物性能力。
        Concept("concept:foraging", "辨认可食植物", domain="nature", difficulty=1.0),
        Concept("concept:water_source", "找到饮水处", domain="nature", difficulty=1.0),

        # 第一层：无前置，可由试错发现。
        Concept("concept:sharp_edge", "敲击石料可获得锐利边缘", difficulty=0.26),
        Concept("concept:binding", "用纤维把两件东西绑在一起", difficulty=0.30),
        Concept("concept:friction_fire", "摩擦可以生火", difficulty=0.16),

        # 第二层：依赖第一层。
        Concept("concept:hafting", "把石片固定在木柄上", requires=("concept:sharp_edge",), difficulty=0.24),
        Concept("concept:cooking", "火可以烤熟食物", requires=("concept:friction_fire",), difficulty=0.45),
        Concept("concept:digging", "用尖器挖掘块根", requires=("concept:sharp_edge",), difficulty=0.28),

        # 第三层：组合型。
        Concept("concept:hunting", "用带尖工具猎取动物", requires=("concept:hafting",), difficulty=0.22),
    ]
}

# 出生时生物性具备的能力。文档 3.2：不能仅靠提示词禁止 AI「知道」某项技术，
# 因此这里刻意保持极小集合，其余一切必须靠经历获得。
INNATE_CONCEPTS = ("concept:foraging", "concept:water_source")


# =====================================================================
# 三、配方：由「已知知识」门控的制造能力（文档 5.3、7.1）
# =====================================================================
# 注意：配方存在不代表人物会做。缺少 concepts 里的任一概念，验证器直接拒绝。

@dataclass(frozen=True)
class Recipe:
    key: str
    name: str
    out_kind: str
    out_qty: int
    inputs: dict[str, int]
    concepts: tuple[str, ...]
    work: int                     # 消耗 tick 数
    base_success: float = 0.7
    tools: tuple[str, ...] = ()   # 需要的工具角色


RECIPES: dict[str, Recipe] = {
    r.key: r
    for r in [
        Recipe("recipe:sharp_stone", "打制锐石片", "sharp_stone", 1,
               {"stone": 2}, ("concept:sharp_edge",), work=2, base_success=0.75),
        Recipe("recipe:stone_knife", "制作石刀", "stone_knife", 1,
               {"sharp_stone": 1, "wood": 1}, ("concept:sharp_edge",), work=3, base_success=0.6),
        Recipe("recipe:stone_axe", "制作石斧", "stone_axe", 1,
               {"sharp_stone": 1, "stick": 1, "fiber": 2},
               ("concept:sharp_edge", "concept:hafting", "concept:binding"),
               work=5, base_success=0.55),
        Recipe("recipe:stick", "修整木棍", "stick", 1,
               {"wood": 1}, (), work=2, base_success=0.8),
        Recipe("recipe:spear", "制作木矛", "spear", 1,
               {"sharp_stone": 1, "stick": 1, "fiber": 1},
               ("concept:sharp_edge", "concept:hafting", "concept:binding"),
               work=5, base_success=0.5),
        Recipe("recipe:campfire", "生起火堆", "campfire", 1,
               {"stick": 2, "wood": 2}, ("concept:friction_fire",), work=4, base_success=0.65),
    ]
}


# =====================================================================
# 四、新物品设计验证用的通用属性体系（文档 5.3、12 章风险表）
# =====================================================================
# AI 可以提出从未被开发者逐项设计过的物品。系统不判断「像不像真的」，
# 而是用材料 / 形态 / 连接 / 用途这组通用属性做结构合法性验证。
#
# 重要约束：这里的每一种材料都必须**在世界中可得**，否则对应的形态表就是
# 不可达内容 —— 设计一定会卡在「材料必须在手上」那一步被拒。
# 原型里曾经列过 hide（兽皮）和 clay（黏土），但 ITEM_DEFS 与地形资源里都没有
# 这两样东西，任何用到它们的设计必然失败。已移除，等世界里真的能获取它们时再加。

MATERIAL_FORMS: dict[str, tuple[str, ...]] = {
    "wood": ("stick", "plank", "branch", "shaft"),
    "stone": ("flake", "core", "hammer", "ball"),
    "fiber": ("cord", "bundle", "net"),
    "bone": ("awl", "shaft", "plate"),
}

FORM_LABELS = {
    "stick": "棍", "plank": "板", "branch": "枝", "shaft": "杆",
    "flake": "锐片", "core": "石核", "hammer": "锤", "ball": "球",
    "cord": "绳", "bundle": "束", "net": "网",
    "awl": "锥", "plate": "片",
}

# 连接方式 → 所需概念
JOINT_CONCEPTS: dict[str, str] = {
    "binding": "concept:binding",
    "hafting": "concept:hafting",
    "stacking": "concept:binding",
    "none": "",
}

# 用途 → 结构要求。每条为 (说明, 判定函数所需的描述性谓词标记)
# 谓词标记在 actions_craft.py 里被翻译成具体检查，避免把逻辑写进数据模型。
USE_REQUIREMENTS: dict[str, tuple[str, ...]] = {
    "cut": ("edge",),
    "chop": ("edge", "handle"),
    "pierce": ("point",),
    "dig": ("point",),
    "strike": ("mass",),
    "carry": ("container",),
    "warm": ("fire",),
}

USE_LABELS = {
    "cut": "切割", "chop": "砍伐", "pierce": "穿刺", "dig": "挖掘",
    "strike": "敲击", "carry": "盛装", "warm": "取暖",
}

# 阶段一能验证的部件数量上限。超出时文档 5.3 要求返回「需要更详细验证」，不得直接判成功。
MAX_DESIGN_PARTS = 3


# =====================================================================
# 五、人物认知结构（主观数据，绝不自动共享）
# =====================================================================

@dataclass
class Memory:
    """人物记忆：不自动共享，可能遗忘、误解或修正（文档 6.1）。"""
    tick: int
    kind: str                    # observe / action / social / result / danger
    text: str
    importance: float = 0.5
    pos: Optional[tuple[int, int]] = None
    tags: dict[str, Any] = field(default_factory=dict)


@dataclass
class KnowledgeEntry:
    """知识来源：文档 3.2 要求记录某条认识是通过什么路径获得的。"""
    key: str
    label: str
    source: str                  # innate / experiment / observed / taught_by:<pid>
    tick: int
    confidence: float = 1.0


@dataclass
class Relationship:
    """两人之间的社会关系。只在实际互动后才创建，不因距离接近自动生成。

    V1 只实现 familiar 和 trust 两个维度，affection 预留但暂不参与决策。
    """
    familiar: float = 0.0       # 熟悉度 0-1，见面互动越多越高
    trust: float = 0.5          # 信任度 0-1，默认中性 0.5
    affection: float = 0.0       # 好感度 -1 到 +1，V1 预留暂不使用
    coop_count: int = 0         # 合作次数（一起传授、互相帮助等）
    first_met_tick: int = 0     # 第一次有效互动的时间
    last_interact_tick: int = 0  # 最近一次互动时间


@dataclass
class Belief:
    """信念：来自他人的断言。与 KnowledgeEntry 严格分开。

    之所以分开：文档 4.x 允许自由交流、隐瞒、撒谎和欺骗。
    别人说「我有一把石斧」只是让我形成信念，不会让我真的获得石斧，
    也不会改变任何客观状态。这是行动验证器的第一道防线。
    """
    statement: str
    about_pid: Optional[int]
    source_pid: Optional[int]
    tick: int
    confidence: float = 0.5
    verified: Optional[bool] = None   # 后来亲眼验证的结果，None 表示未经核实


@dataclass(frozen=True)
class TileSnapshot:
    """某个地块在人物眼里的**只读**快照。

    为什么需要它：原型第一版把 `person.known_tiles` 用 `MappingProxyType`
    包起来交给 AI，然后认为它是只读的。这是错的 —— MappingProxyType 只禁止
    增删**键**，不禁止修改**值**，而值是可变 dataclass。
    AI 因此可以直接 `view.known_tiles[key].resources['berry'] = 99999`
    改掉人物的地理知识，而且这个改动会随存档持久化。
    对抗性复核用探针复现过：全程行动计数为 0，世界指纹却变了。

    所以视图里根本不放可写对象：字段全部拷成不可变类型，
    resources 也换成 tuple（不可变、且比 MappingProxyType 更轻）。
    """
    biome: str
    resources: tuple[tuple[str, float], ...]
    seen_tick: int
    explorable: bool
    elevation: float
    reachable: bool

    def resource(self, kind: str) -> float:
        for k, v in self.resources:
            if k == kind:
                return v
        return 0.0

    def as_dict(self) -> dict[str, float]:
        return dict(self.resources)


@dataclass
class TileMemory:
    """人物自己的地理知识。文档 3.2：人物只知道观察、探索、交流或推理所得。"""
    biome: str
    resources: dict[str, float]
    seen_tick: int
    explorable: bool = True
    # 人物能观察到地势高低。这不是「知识」，是感官信息，
    # 但它让人物可以做出「往低处走更可能遇到水」这类自己的推理。
    elevation: float = 0.0
    # 「据我所知，从我现在的位置走不到那里」。由失败的行动反馈写入，
    # 是文档 5.1 第 7 步「修正原有认识」的一种具体形式。
    reachable: bool = True


@dataclass
class Goal:
    """目标与计划：帮助行为连续，但允许人物自主改变（文档 4.4）。"""
    kind: str
    text: str
    created_tick: int
    steps: list[str] = field(default_factory=list)
    done_steps: list[str] = field(default_factory=list)
    progress: float = 0.0
    updated_tick: int = 0
    failed_reason: Optional[str] = None


@dataclass
class Event:
    """客观历史：与人物记忆分开。人物忘记不等于事件未发生（文档 6.1）。"""
    tick: int
    kind: str
    text: str
    actors: list[int] = field(default_factory=list)
    pos: Optional[tuple[int, int]] = None
    importance: float = 0.5


@dataclass
class ActionState:
    """人物当前正在进行的行动。action 为 actions.Action 实例。"""
    action: Any
    total: int
    remaining: int
    started_tick: int
    trace: list[str] = field(default_factory=list)


# =====================================================================
# 六、物品实例与世界遗留物
# =====================================================================

@dataclass
class Item:
    iid: int
    kind: str
    qty: int = 1
    pos: Optional[tuple[int, int]] = None   # None 表示被人持有
    holder: Optional[int] = None            # 人物 id
    quality: float = 1.0
    durability: float = 0.0
    props: dict[str, Any] = field(default_factory=dict)   # 新设计物品的通用属性
    created_tick: int = 0
    created_by: Optional[int] = None

    @property
    def definition(self) -> ItemDef:
        """物品定义。AI 创造的新物品没有预置定义，此时从通用属性还原。

        文档 5.3：新物品由 AI 提出设计，并基于通用材料、形状、连接方式、
        重量、耐久性和用途等属性进行验证。这些属性就存在 props 里。
        """
        d = ITEM_DEFS.get(self.kind)
        if d is not None:
            return d
        p = self.props
        return ItemDef(
            kind=self.kind,
            name=str(p.get("name", self.kind)),
            category=str(p.get("category", "material")),
            stackable=False,
            tool_role=p.get("tool_role"),
            durability=float(p.get("durability", 0.0)),
            mass=float(p.get("mass", 1.0)),
        )

    @property
    def name(self) -> str:
        if self.props.get("name"):
            return str(self.props["name"])
        return self.definition.name


# =====================================================================
# 七、人物
# =====================================================================

@dataclass
class Person:
    pid: int
    name: str
    sex: str
    birth_tick: int
    age_years: float
    pos: tuple[int, int]

    # 身体状态：由模拟系统维护（文档 4.2 左列）
    hunger: float = 0.0     # 0 饱 → 100 极饿
    thirst: float = 0.0     # 0 不渴 → 100 极渴
    fatigue: float = 15.0   # 0 精神 → 100 力竭
    warmth: float = 70.0    # 0 冻僵 → 100 很热
    health: float = BODY_MAX

    alive: bool = True
    death_tick: Optional[int] = None
    death_cause: Optional[str] = None
    is_player: bool = False  # 是否是玩家扮演的角色

    # 诊断：分项累计健康损失（key 是伤害来源，见 sim.Metabolize 定义的来源名）。
    # 只用于死亡诊断（"到底是被什么杀死的"），不参与游戏规则结算，
    # 因此标 persist=False 不进存档，避免污染确定性指纹。
    # 格式：{"cold": 8.0, "hunger": 3.0, ...}
    dmg_history: dict[str, float] = field(default_factory=dict,
                                          repr=False, compare=False,
                                          metadata={"persist": False})

    # 生育与家庭
    partner_id: Optional[int] = None       # 伴侣 pid
    pregnant_ticks: Optional[int] = None   # 怀孕天数（None=未怀孕）
    birth_cooldown: int = 0                # 产后冷却（ticks）
    mother_id: Optional[int] = None        # 母亲 pid
    father_id: Optional[int] = None        # 父亲 pid

    inventory: list[int] = field(default_factory=list)   # item id
    knowledge: dict[str, KnowledgeEntry] = field(default_factory=dict)
    beliefs: dict[str, Belief] = field(default_factory=dict)
    # 「我确认过这个人已经掌握什么」。只能通过实际交谈得知，不是全知（文档 3.2）。
    social_map: dict[int, list[str]] = field(default_factory=dict)
    # 社会关系：只记录实际互动过的人，key 是对方 pid
    relationships: dict[int, Relationship] = field(default_factory=dict)
    memories: list[Memory] = field(default_factory=list)
    known_tiles: dict[int, TileMemory] = field(default_factory=dict)

    goal: Optional[Goal] = None
    action: Optional[ActionState] = None

    # 刚走过的地方。用来避免在寻找目标时来回打转（走回头路），
    # 这属于人物的短程空间记忆，不是世界状态。
    trail: list[int] = field(default_factory=list)
    # 亲自站过的所有地块。找水这类「搜索」行为只朝没去过的地方走，
    # 保证搜索在空间上单调推进，不会重新走回已经确认没有水的地方。
    visited: set[int] = field(default_factory=set)

    # 地理知识版本号。每次 knowledge/known_tiles 发生变化时 +1。
    # 只用来让 build_view 安全地缓存只读视图：视图构建要冻结全部地块，
    # 每人每次决策重建一遍会成为主要开销（实测占 ~25%）。
    tiles_version: int = 0
    # 只读视图缓存（不进存档）。按地块键存，写入某地块时只失效那一个键 ——
    # 整表失效是不行的：资源再生每 tick 都会改动个别地块，
    # 一失效整表就让缓存命中率归零。
    tile_cache: dict = field(default_factory=dict, repr=False, compare=False,
                             metadata={"persist": False})

    def touch_tiles(self, key: Optional[int] = None) -> None:
        """标记地理知识已变化。

        key 给定时只失效该地块的缓存视图；不给定时失效全部。
        所有写 known_tiles 的地方都必须调用它，否则 AI 会看到过时的快照。
        """
        self.tiles_version += 1
        if key is None:
            self.tile_cache.clear()
        else:
            self.tile_cache.pop(key, None)

    # 性格不由固定标签预设，而是从经历中逐渐形成的连续倾向（文档 2 章）。
    traits: dict[str, float] = field(default_factory=dict)

    # 模型适配（文档 10.1、10.2）：换模型不重置人物。
    model_id: str = "scripted"
    ai_calls: int = 0
    last_ai_tick: int = -10 ** 9
    # 由 AiScheduler 维护的退避时间点：AI 不必每 tick 思考（文档 4.3）
    defer_until: int = 0

    # 预留：繁衍与遗传（文档附录待细化项）
    parents: list[int] = field(default_factory=list)

    # ---- 便捷方法 ----
    def knows(self, concept_key: str) -> bool:
        return concept_key in self.knowledge

    def memory_summary(self, n: int = 6) -> list[str]:
        recent = sorted(self.memories, key=lambda m: -m.tick)[:n]
        return [m.text for m in recent]

    def push_memory(self, mem: Memory, cap: int = 200) -> None:
        """写入记忆，并把低重要性的陈旧记忆压缩掉（文档 6.4 历史记录成本控制）。

        memories 始终保持**按时间升序**。原型第一版在压缩时按 (importance, tick)
        排序却没有排回去，导致 build_view 用切片取的「最近经历」其实是按重要性
        排出来的，不是最近的。现在压缩走临时变量，列表本身不动。
        """
        self.memories.append(mem)
        if len(self.memories) > cap:
            # 保留重要性高的；同等重要性时保留较新的
            keep = sorted(self.memories, key=lambda m: (m.importance, m.tick))[len(self.memories) - cap:]
            keep.sort(key=lambda m: m.tick)
            self.memories = keep

    def recent_memories(self, n: int = 6) -> list[Memory]:
        """按时间取最近 n 条。不依赖列表是否有序（防御性，代价可忽略）。"""
        if len(self.memories) <= n:
            return list(self.memories)
        return sorted(self.memories, key=lambda m: m.tick)[-n:]


# =====================================================================
# 八、姓名生成（不预设身份与亲属关系，文档 2 章）
# =====================================================================

_SYL_A = ["石", "禾", "溪", "岩", "木", "土", "火", "雨", "风", "谷",
          "林", "川", "苔", "松", "鹿", "羽", "砂", "盐", "荆", "野"]
_SYL_B = ["牙", "青", "原", "子", "生", "泽", "丘", "丰", "耳", "影",
          "角", "尾", "根", "芽", "手", "足", "目", "口", "背", "骨"]


def random_name(rng: Any, used: set[str]) -> str:
    """生成世界内的名字。与人物性格、出身无关，仅用于区分个体。"""
    for _ in range(200):
        n = rng.choice(_SYL_A) + rng.choice(_SYL_B)
        if n not in used:
            used.add(n)
            return n
    n = f"无名{len(used)}"
    used.add(n)
    return n