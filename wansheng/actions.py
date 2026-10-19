# -*- coding: utf-8 -*-
"""行动系统与行动验证器 —— 阶段一的核心。

对应设计文档 5.1「行动闭环」：

    1 观察   → ai.PersonView 提供人物自己知道的信息（不是全局地图）
    2 思考   → ai.Brain.decide 产出 Intent（自然语言 + 结构化提议）
    3 结构化 → Intent.action 已是结构化行动；自由文本只进日志，不进状态
    4 验证   → 本模块 validate()：检查位置、材料、能力、工具、时间、环境、因果条件
    5 执行   → sim.Simulation 每 tick 推进 ActionState
    6 结算   → Action.complete() 返回 Outcome
    7 反馈   → Outcome 转成记忆与知识，写回人物

文档 5.1 的硬性约束在这里落地：
    「AI 可以提出行动，但不能仅靠说『我做到了』就让结果发生。」
具体做法：世界状态的唯一写入口是 Action.complete()，而它只有在 validate() 通过后
才可能被调用。AI 输出的自由文本（含各类宣称）根本不在这条路径上，见 ai.Intent.claims。
"""
from __future__ import annotations

import dataclasses
from dataclasses import dataclass, field
from typing import Any, Optional

from .model import ActionState, BODY_MAX, Person
from .world import World

# 验证结论码
OK = "OK"
REJECT = "REJECT"
NEED_MORE = "NEED_MORE"


@dataclass
class Verdict:
    """行动验证结果。

    NEED_MORE 对应文档 5.3：「对于当前规则无法验证的复杂设计，系统不应直接判定成功；
    可以返回需要更多材料、步骤或更详细验证的结果。」
    """
    ok: bool
    code: str
    reason: str
    unmet: list[str] = field(default_factory=list)
    hint: str = ""

    @staticmethod
    def accept(reason: str = "条件满足") -> "Verdict":
        return Verdict(True, OK, reason)

    @staticmethod
    def deny(reason: str, unmet: Optional[list[str]] = None, hint: str = "") -> "Verdict":
        return Verdict(False, REJECT, reason, unmet or [], hint)

    @staticmethod
    def need_more(reason: str, unmet: Optional[list[str]] = None, hint: str = "") -> "Verdict":
        return Verdict(False, NEED_MORE, reason, unmet or [], hint)


@dataclass
class Outcome:
    """行动结算结果。success=False 不代表人物愚笨（文档 4.4）。"""
    success: bool
    text: str
    partial: bool = False
    log: list[str] = field(default_factory=list)


class Action:
    """通用行动基类。

    文档 5.2：第一版不预先写出所有可能的剧情，先实现通用行动类型，
    AI 把它们组合成新计划。所有子类都是 dataclass，因此可以整体存档。
    """
    NAME = "action"
    LABEL = "行动"

    def params(self) -> dict:
        return {}

    def describe(self) -> str:
        return self.LABEL

    # ---- 子类必须实现 ----
    def check(self, world: World, person: Person) -> Verdict:
        raise NotImplementedError

    def duration(self, world: World, person: Person) -> int:
        return 1

    def complete(self, world: World, person: Person) -> Outcome:
        raise NotImplementedError

    # ---- 可选钩子 ----
    def on_tick(self, world: World, person: Person) -> None:
        """每 tick 推进时的副作用（例如途中逐步移动）。"""
        return None

    def on_rejected(self, world: World, person: Person, verdict: "Verdict") -> None:
        """行动被验证器拒绝后的反馈。

        文档 5.1 第 7 步要求「把真实结果交给人物，形成新记忆或修正原有认识」。
        一次失败的尝试同样是真实结果：人物应该因此更新自己的认识，
        而不是下一回合原样再试一次。这个方法就是那个更新点。
        """
        return None

    def interrupts_sleep(self) -> bool:
        return False


# =====================================================================
# 注册表：行动名 → 实现类
# =====================================================================

REGISTRY: dict[str, type[Action]] = {}


def register(cls: type[Action]) -> type[Action]:
    REGISTRY[cls.NAME] = cls
    return cls


def build_action(name: str, params: Optional[dict] = None) -> Action:
    """从存档或 AI 输出重建行动实例。

    这里会严格校验参数。原因是对抗性复核发现的一条真实崩溃路径：
    模型输出「结构合法、参数非法」的行动时（`rest{ticks:'six'}`、
    `move_to{target:null}`、`gather{pos:'ab'}` 等），异常会一路冒到
    `Simulation.tick()`，把整个世界的模拟打断。
    而文档 12 章明确要求「模型输出不稳定 → 使用结构化行动、状态校验、错误处理；
    不能让无效输出直接修改世界」。所以这里把参数错误**变成一次被拒绝的行动**，
    而不是一次崩溃。

    行动类必须已注册（导入 actions_basic / actions_craft / actions_social 即完成注册）。
    """
    cls = REGISTRY.get(name)
    if cls is None:
        raise KeyError(f"未注册的行动类型：{name}")

    fields_by_name = {f.name: f for f in dataclasses.fields(cls)}
    clean: dict = {}
    for key, value in (params or {}).items():
        f = fields_by_name.get(key)
        if f is None:
            continue                      # 忽略未知参数，不让它污染实例
        clean[key] = _coerce(f, value)
    try:
        return cls(**clean)
    except (TypeError, ValueError) as exc:
        raise KeyError(f"行动 {name} 的参数不合法：{exc}") from exc


def _coerce(f, value):
    """把 JSON 里常见的错误类型尽量收敛到声明类型；收不了就抛，由上层拒绝。"""
    if value is None:
        raise ValueError(f"参数 {f.name} 不能为空")
    if f.type in ("int", int):
        if isinstance(value, bool):
            raise ValueError(f"参数 {f.name} 不能是布尔值")
        if isinstance(value, str):
            if not value.strip().lstrip("+-").isdigit():
                raise ValueError(f"参数 {f.name} 需要整数，收到 {value!r}")
            return int(value)
        if isinstance(value, float):
            if value != int(value):
                raise ValueError(f"参数 {f.name} 需要整数，收到 {value!r}")
            return int(value)
        return int(value)
    if f.type in ("float", float):
        if isinstance(value, bool):
            raise ValueError(f"参数 {f.name} 不能是布尔值")
        return float(value)
    if f.type in ("str", str):
        return str(value)
    # tuple[int, int] 这类坐标：JSON 里只有数组，必须转成 tuple 才能保持不可变。
    # 长度和元素类型都要校验：`[1, 2, 3]` 或 `[1]` 都必须是明确的参数错误，
    # 而不是一个"能构造出来但在到达时崩掉"的行动。
    if "tuple" in str(f.type) or "Tuple" in str(f.type):
        if not isinstance(value, (list, tuple)):
            raise ValueError(f"参数 {f.name} 需要数组，收到 {value!r}")
        if len(value) != 2:
            raise ValueError(f"参数 {f.name} 需要两个元素的坐标，收到 {value!r}")
        out = []
        for item in value:
            if isinstance(item, bool) or not isinstance(item, (int, float)):
                raise ValueError(f"参数 {f.name} 的坐标必须是数字，收到 {item!r}")
            if isinstance(item, float) and item != int(item):
                raise ValueError(f"参数 {f.name} 的坐标必须是整数，收到 {item!r}")
            out.append(int(item))
        return tuple(out)
    return value


def safe_action(name: str, params: Optional[dict] = None) -> tuple[Optional[Action], str]:
    """构造行动但绝不抛异常。返回 (行动或 None, 失败原因)。"""
    try:
        return build_action(name, params), ""
    except (KeyError, TypeError, ValueError) as exc:
        return None, str(exc)


def known_actions() -> list[str]:
    return sorted(REGISTRY)


# =====================================================================
# 统一验证器（文档 5.1 第 4 步）
# =====================================================================

def validate(world: World, person: Person, action: Action) -> Verdict:
    """行动验证器的唯一入口。

    先做所有行动共有的检查，再交给具体行动检查自身前提。
    返回 REJECT 表示该行动不可能发生；返回 NEED_MORE 表示信息或条件不足，
    系统不判成功，也不消耗世界状态。
    """
    # 1. 行动者必须存活
    if not person.alive:
        return Verdict.deny(f"{person.name} 已死亡，无法行动", ["alive"])

    # 2. 行动者不能同时进行两件事
    if person.action is not None:
        return Verdict.deny(f"{person.name} 正在「{person.action.action.describe()}」中", ["idle"])

    # 3. 力竭保护：文档 4.2 把疲劳列为模拟系统维护的客观状态
    if person.fatigue >= 99.0 and action.NAME != "rest":
        return Verdict.deny(f"{person.name} 已力竭，需要休息", ["fatigue"], "先执行 rest")

    # 4. 位置必须在世界内
    x, y = person.pos
    if not world.terrain.in_bounds(x, y):
        return Verdict.deny(f"{person.name} 的位置 ({x},{y}) 已越界", ["in_bounds"])

    # 5. 具体行动的前提条件
    return action.check(world, person)


def start_action(world: World, person: Person, action: Action) -> tuple[bool, Verdict]:
    """验证并开始一个行动。这是世界状态被改变的必经入口。"""
    verdict = validate(world, person, action)
    if not verdict.ok:
        world.stats["actions_rejected"] += 1
        return False, verdict

    duration = max(1, int(action.duration(world, person)))
    person.action = ActionState(
        action=action, total=duration, remaining=duration,
        started_tick=world.tick,
    )
    world.stats["actions_started"] += 1
    return True, verdict


def cancel_action(world: World, person: Person, reason: str) -> None:
    """中断当前行动。不计为成功，也不产生世界状态收益。"""
    if person.action is None:
        return
    desc = person.action.action.describe()
    person.action = None
    world.add_event("interrupt", f"{person.name} 的「{desc}」被打断：{reason}",
                    actors=[person.pid], pos=person.pos, importance=0.2)