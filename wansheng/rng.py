# -*- coding: utf-8 -*-
"""确定性随机源。

为什么不用全局 random：
设计文档 12 章要求「用统一世界时钟、确定性规则、重要事件记录和存档校验维持一致性」，
以及 8.1「历史跳跃」必须与详细模拟共用同一套因果规则。这要求同一 seed 的世界
在任何机器、任何调用顺序下都产生相同结果。

因此：
1. 不使用全局 random，所有随机必须来自 World 上的 Rng 实例。
2. 每个子系统用独立子流（stream），避免 A 模块多调一次随机就改变 B 模块的结果。
3. 子流种子用 sha256 派生，不能用内置 hash()（它对 str 每进程随机化）。
4. Rng 状态可完整序列化，读档后可无缝继续。
"""
from __future__ import annotations

import hashlib
import random
from typing import Any, Sequence


def stable_seed(*parts: Any) -> int:
    """跨进程、跨机器稳定的种子派生。"""
    raw = "|".join(str(p) for p in parts).encode("utf-8")
    return int.from_bytes(hashlib.sha256(raw).digest()[:8], "big")


class Rng:
    """可序列化、可派生子流的确定性随机源。"""

    __slots__ = ("base_seed", "name", "_r")

    __slots__ = ("base_seed", "name", "_r", "_streams")

    def __init__(self, base_seed: int | str, name: str = "root"):
        self.base_seed = base_seed
        self.name = name
        self._r = random.Random(stable_seed(base_seed, name))
        self._streams: dict[str, "Rng"] = {}

    # ---- 派生 ----
    def stream(self, name: str) -> "Rng":
        """取得一个**持久**的命名子流。同一父流下同名子流互不影响。

        注意这里是缓存而不是每次新建。原型阶段这里写成了
        `return Rng(self.base_seed, f"{self.name}/{name}")`，即每次调用都新建一条
        同种子随机线 —— 后果是同一处代码每次抽到的第一个值完全相同：
        某个概念的试错判定一旦第一次失败，就永远失败；某个配方的成功率一旦第一次
        通过，就永远通过。实测表现为「所有人都秒会绑扎，而摩擦生火试了 1834 次
        一次都没成功」。这是随机数用法错误，不是平衡问题。

        子流的意义在于让各子系统的随机数互不干扰（A 模块多抽一次不会改变 B 模块
        的结果），因此必须缓存并且随存档一起保存。
        """
        sub = self._streams.get(name)
        if sub is None:
            sub = Rng(self.base_seed, f"{self.name}/{name}")
            self._streams[name] = sub
        return sub

    def fork(self, name: str, index: int) -> "Rng":
        """按索引派生子流，用于「每个实体一条独立随机线」。"""
        return self.stream(f"{name}#{index}")

    # ---- 取值 ----
    def random(self) -> float:
        return self._r.random()

    def uniform(self, a: float, b: float) -> float:
        return self._r.uniform(a, b)

    def randint(self, a: int, b: int) -> int:
        return self._r.randint(a, b)

    def gauss(self, mu: float, sigma: float) -> float:
        return self._r.gauss(mu, sigma)

    def chance(self, p: float) -> bool:
        """以概率 p 返回 True。"""
        return self._r.random() < p

    def choice(self, seq: Sequence[Any]) -> Any:
        return self._r.choice(list(seq))

    def choices(self, seq: Sequence[Any], weights: Sequence[float], k: int = 1) -> list:
        return self._r.choices(list(seq), weights=list(weights), k=k)

    def sample(self, seq: Sequence[Any], k: int) -> list:
        return self._r.sample(list(seq), k)

    def shuffle(self, seq: list) -> None:
        self._r.shuffle(seq)

    # ---- 状态序列化：读档后必须能继续产生同一序列 ----
    def get_state(self) -> dict:
        """包含自身状态与**所有子流**的状态。

        子流必须一起保存，否则读档后子流会从初始种子重新开始，
        与不读档一直跑下去的结果分岔。
        """
        version, internal, gauss_next = self._r.getstate()
        return {
            "version": version,
            "internal": list(internal),
            "gauss_next": gauss_next,
            "streams": {name: sub.get_state() for name, sub in self._streams.items()},
        }

    def set_state(self, state: dict) -> None:
        self._r.setstate((state["version"], tuple(state["internal"]), state["gauss_next"]))
        self._streams = {}
        for name, sub_state in (state.get("streams") or {}).items():
            sub = Rng(self.base_seed, f"{self.name}/{name}")
            sub.set_state(sub_state)
            self._streams[name] = sub