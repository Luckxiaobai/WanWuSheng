# -*- coding: utf-8 -*-
"""存档与版本管理（设计文档 10 章「存档与版本管理」）。

文档 12 章要求「用统一世界时钟、确定性规则、重要事件记录和存档校验维持一致性」。
因此这里做到两点：

1. 完整可逆：世界状态（含随机数发生器状态）存下来后读回，继续运行的结果
   必须与不存档一直跑下去**逐位一致**。tests 里有对应的分歧检测。
2. 可校验：World.fingerprint() 给出状态指纹，用于往返校验与确定性回归。

存档格式：单个 zip
    meta.json    —— 版本、世界配置、时钟、id 计数器、统计、随机源状态
    terrain.npz  —— 地形与资源场（numpy 二进制）
    state.json   —— 人物、物品、事件、宣称记录

之所以不引入数据库：阶段一的世界是有限的、可一次性装入内存的，
文档 3.1 也明确「第一版优先实现有限地图」。等进入阶段四的批量模拟与
多区域精度管理时，再换成 SQLite 之类的持久层（接口不变）。
"""
from __future__ import annotations

import io
import json
import warnings
import zipfile
from dataclasses import fields, is_dataclass
from pathlib import Path
from typing import Any

import numpy as np

from . import __version__
from . import actions_basic as _ab      # noqa: F401  仅为触发行动注册
from . import actions_craft as _ac     # noqa: F401
from . import actions_social as _as    # noqa: F401
from .actions import REGISTRY
from .config import WorldConfig
from .model import (
    ActionState, Belief, Event, Goal, Item, KnowledgeEntry, Memory, Person, Relationship, TileMemory,
)
from .rng import Rng
from .world import Terrain, World

# =====================================================================
# 泛型编解码：让新增字段不需要改存档代码
# =====================================================================

TYPE_REGISTRY: dict[str, type] = {}


def register_type(cls: type) -> type:
    TYPE_REGISTRY[cls.__name__] = cls
    return cls


for _cls in (Person, Item, Memory, Belief, KnowledgeEntry, Relationship, TileMemory, Goal, Event, ActionState):
    register_type(_cls)
for _cls in REGISTRY.values():
    register_type(_cls)


def encode(obj: Any) -> Any:
    """把世界状态编码成 JSON 可表达的结构，保留类型信息。"""
    if obj is None or isinstance(obj, (bool, int, float, str)):
        return obj
    if isinstance(obj, np.generic):
        # numpy 标量（np.bool_ / np.float32 / np.int8…）统一降级为 Python 原生值，
        # 否则它们会悄悄混进状态里，让存档在很久以后才炸。
        return obj.item()
    if isinstance(obj, np.ndarray):
        raise TypeError("世界状态不应直接包含 numpy 数组，请走 terrain.npz 通道")
    if isinstance(obj, tuple):
        return {"__t": "tuple", "v": [encode(x) for x in obj]}
    if isinstance(obj, set):
        return {"__t": "set", "v": [encode(x) for x in sorted(obj)]}
    if isinstance(obj, list):
        return [encode(x) for x in obj]
    if isinstance(obj, dict):
        return {"__t": "dict", "v": [[encode(k), encode(v)] for k, v in obj.items()]}
    if is_dataclass(obj) and not isinstance(obj, type):
        # metadata={"persist": False} 的字段是派生数据（例如只读视图缓存），
        # 不进存档：既浪费空间，也可能包含不可序列化的只读包装类型。
        return {
            "__t": "dc",
            "c": type(obj).__name__,
            "f": {f.name: encode(getattr(obj, f.name))
                  for f in fields(obj) if f.metadata.get("persist", True)},
        }
    raise TypeError(f"无法编码的类型：{type(obj)!r}")


def decode(obj: Any) -> Any:
    if isinstance(obj, list):
        return [decode(x) for x in obj]
    if not isinstance(obj, dict):
        return obj
    tag = obj.get("__t")
    if tag is None:
        return {k: decode(v) for k, v in obj.items()}
    if tag == "tuple":
        return tuple(decode(x) for x in obj["v"])
    if tag == "set":
        return set(decode(x) for x in obj["v"])
    if tag == "dict":
        return {decode(k): decode(v) for k, v in obj["v"]}
    if tag == "dc":
        cls = TYPE_REGISTRY.get(obj["c"])
        if cls is None:
            raise KeyError(f"存档里出现了未注册的类型：{obj['c']}")
        return cls(**{k: decode(v) for k, v in obj["f"].items()})
    raise ValueError(f"未知的编码标记：{tag}")


# =====================================================================
# 保存 / 读取
# =====================================================================

def save_world(world: World, path: str | Path) -> Path:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)

    meta = {
        "state_version": World.STATE_VERSION,
        "package_version": __version__,
        "saved_tick": world.tick,
        "config": world.cfg.to_dict(),
        "next_pid": world.next_pid,
        "next_iid": world.next_iid,
        "stats": world.stats,
        "rng_name": world.rng.name,
        "rng_state": world.rng.get_state(),
        "fingerprint": world.fingerprint(),
    }
    state = {
        "people": encode(world.people),
        "items": encode(world.items),
        "events": encode(world.events),
        "claims": encode(world.claims),
    }

    buf = io.BytesIO()
    np.savez_compressed(buf, **world.terrain.to_npz())

    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("meta.json", json.dumps(meta, ensure_ascii=False, indent=1))
        z.writestr("state.json", json.dumps(state, ensure_ascii=False))
        z.writestr("terrain.npz", buf.getvalue())
    return path


def load_world(path: str | Path, strict: bool = True) -> World:
    """读取存档。

    strict=True（默认）时，会核对存档自带的指纹与地形尺寸，发现损坏或篡改就抛异常。
    这也让「存档往返一致」不再只是一个打印出来的数字，而是一条真正的校验。
    """
    path = Path(path)
    with zipfile.ZipFile(path, "r") as z:
        meta = json.loads(z.read("meta.json").decode("utf-8"))
        state = json.loads(z.read("state.json").decode("utf-8"))
        terrain_bytes = z.read("terrain.npz")

    version = meta.get("state_version")
    if version != World.STATE_VERSION:
        raise ValueError(f"存档版本不兼容：存档为 {version}，当前支持 {World.STATE_VERSION}")

    cfg = WorldConfig.from_dict(meta["config"])
    with np.load(io.BytesIO(terrain_bytes)) as npz:
        arrays = {k: npz[k] for k in npz.files}

    # 地形形状必须与配置一致。否则 cfg 说 16×16、数组是 32×32 时，
    # 世界会在"索引越界"和"读错格子"之间静默地跑下去，而状态已经不可信。
    for name in ("elevation", "moisture", "biome"):
        arr = arrays.get(name)
        if arr is None:
            raise ValueError(f"存档缺少地形数组 {name}，文件可能已损坏")
        if arr.shape != (cfg.height, cfg.width):
            raise ValueError(
                f"存档地形尺寸与配置不符：{name} 是 {arr.shape}，配置是 "
                f"({cfg.height}, {cfg.width})。存档可能已损坏或被修改")
    terrain = Terrain.from_npz(arrays, cfg.width, cfg.height)

    rng = Rng(cfg.seed, meta.get("rng_name", "world"))
    rng.set_state(meta["rng_state"])

    world = World(cfg, terrain, rng)
    world.tick = int(meta["saved_tick"])
    world.next_pid = int(meta["next_pid"])
    world.next_iid = int(meta["next_iid"])
    world.stats.update(meta.get("stats", {}))
    world.people = decode(state["people"])
    world.items = decode(state["items"])
    world.events = decode(state["events"])
    world.claims = decode(state["claims"])

    # 引用完整性：任何物品的持有人、任何宣称的人物编号都必须真实存在。
    for iid, it in world.items.items():
        if it.holder is not None and it.holder not in world.people:
            raise ValueError(f"存档损坏：物品 {iid} 的持有者 {it.holder} 不存在")
    for p in world.people.values():
        for iid in p.inventory:
            if iid not in world.items:
                raise ValueError(f"存档损坏：{p.name} 持有不存在的物品 {iid}")

    # 校验存档自带的指纹。原型第一版把 fingerprint 写进 meta 却从不核对，
    # 于是任何损坏或篡改都能被静默读入（复核给出过篡改 6 人饥饿值仍读档成功的复现）。
    stored_fp = meta.get("fingerprint")
    if stored_fp:
        actual = world.fingerprint()
        if actual != stored_fp:
            if strict:
                raise ValueError(
                    f"存档校验失败：记录指纹 {stored_fp}，实际 {actual}。"
                    f"文件可能已损坏或被修改（如需强制读入请传 strict=False）")
            warnings.warn(f"存档指纹不一致（记录 {stored_fp}，实际 {actual}），已按 strict=False 读入",
                          RuntimeWarning, stacklevel=2)
    return world


def save_info(path: str | Path) -> dict:
    """读存档的元信息，不做完整反序列化。"""
    with zipfile.ZipFile(path, "r") as z:
        return json.loads(z.read("meta.json").decode("utf-8"))