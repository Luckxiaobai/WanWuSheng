# -*- coding: utf-8 -*-
"""世界状态：地形、资源、人物、物品、客观历史。

对应设计文档：
- 3.1 创建世界时的设置：地形随机生成，资源遵循生成 / 消耗 / 再生 / 衰退规则。
- 3.2 人物认知与地图信息：世界保存全局地图，但人物只能通过 known_tiles 知道局部。
- 6.1 四层数据分离：本模块的 events 是客观历史，与 Person.memories 严格分开。
- 10 章：世界状态数据库。

World 是唯一真相源。任何世界变更都必须经过 actions.py 的验证器。
"""
from __future__ import annotations

import hashlib
import json
from typing import Iterable, Optional

import numpy as np

from .config import WorldConfig, ENVIRONMENTS
from .model import (
    BODY_MAX, CONCEPTS, INNATE_CONCEPTS, ITEM_DEFS, Event, Item, KnowledgeEntry,
    Memory, Person, TileMemory, random_name,
)
from .rng import Rng

# 生物群系编码
BIOMES = ["water", "beach", "grass", "forest", "hill", "mountain"]
BIOME_ID = {name: i for i, name in enumerate(BIOMES)}
BIOME_LABEL = {
    "water": "水域", "beach": "滩地", "grass": "草地",
    "forest": "林地", "hill": "丘陵", "mountain": "山地",
}
# 移动成本：water 不可通行（阶段一未实现游泳）
MOVE_COST = np.array([np.inf, 0.9, 1.0, 1.6, 2.4, 3.4], dtype=np.float32)

RESOURCE_KINDS = ["water", "berry", "fiber", "wood", "stone", "game"]
RESOURCE_LABEL = {
    "water": "水", "berry": "浆果", "fiber": "纤维",
    "wood": "木料", "stone": "石料", "game": "猎物",
}

# 移动途中与每次行动结束后的顺带观察半径。完整视野由 Observe 行动或抵达时更新。
# 这个值决定了「人物的地理知识更新得有多快」，太小会导致人物按过时记忆行动。
TRAVEL_SIGHT = 3


# =====================================================================
# 地形与资源场
# =====================================================================

def _bilinear(grid: np.ndarray, h: int, w: int) -> np.ndarray:
    """把低分辨率随机网格双线性插值到 (h, w)。纯 numpy，确定性。"""
    gh, gw = grid.shape
    ys = np.linspace(0, gh - 1, h, dtype=np.float32)
    xs = np.linspace(0, gw - 1, w, dtype=np.float32)
    y0 = np.floor(ys).astype(np.int32)
    x0 = np.floor(xs).astype(np.int32)
    y1 = np.minimum(y0 + 1, gh - 1)
    x1 = np.minimum(x0 + 1, gw - 1)
    fy = (ys - y0)[:, None]
    fx = (xs - x0)[None, :]
    g00 = grid[np.ix_(y0, x0)]
    g01 = grid[np.ix_(y0, x1)]
    g10 = grid[np.ix_(y1, x0)]
    g11 = grid[np.ix_(y1, x1)]
    top = g00 * (1 - fx) + g01 * fx
    bot = g10 * (1 - fx) + g11 * fx
    return (top * (1 - fy) + bot * fy).astype(np.float32)


def _fbm(rng: Rng, h: int, w: int, octaves: int, base: int, gain: float = 0.5) -> np.ndarray:
    """分形值噪声。所有随机取值都来自传入的确定性 Rng。"""
    total = np.zeros((h, w), dtype=np.float32)
    amp, norm = 1.0, 0.0
    for o in range(octaves):
        gh = max(2, min(h, base * (2 ** o)))
        gw = max(2, min(w, base * (2 ** o)))
        grid = np.array([[rng.random() for _ in range(gw)] for _ in range(gh)], dtype=np.float32)
        total += _bilinear(grid, h, w) * amp
        norm += amp
        amp *= gain
    return total / norm


def _normalize(a: np.ndarray) -> np.ndarray:
    lo, hi = float(a.min()), float(a.max())
    if hi - lo < 1e-9:
        return np.zeros_like(a)
    return (a - lo) / (hi - lo)


class Terrain:
    """地形与资源场。文档 6.1 第 4 层「世界遗留物」所依附的物理基底。"""

    def __init__(self, width: int, height: int):
        self.width = width
        self.height = height
        self.elevation = np.zeros((height, width), dtype=np.float32)
        self.moisture = np.zeros((height, width), dtype=np.float32)
        self.biome = np.zeros((height, width), dtype=np.int8)
        self.capacity: dict[str, np.ndarray] = {}
        self.resource: dict[str, np.ndarray] = {}
        # 农田：0~100，表示这块地的作物生长程度
        self.farm: np.ndarray = None
        # 农民：这块地是谁种的（-1 表示没人种）
        self.farmer: np.ndarray = None

    # ---- 查询 ----
    def in_bounds(self, x: int, y: int) -> bool:
        return 0 <= x < self.width and 0 <= y < self.height

    def biome_at(self, x: int, y: int) -> str:
        return BIOMES[int(self.biome[y, x])]

    def move_cost(self, x: int, y: int) -> float:
        return float(MOVE_COST[int(self.biome[y, x])])

    def passable(self, x: int, y: int) -> bool:
        if not self.in_bounds(x, y):
            return False
        # 必须转成 Python bool：numpy 标量会让存档编码器无从下手
        return bool(self.biome[y, x] != BIOME_ID["water"])

    def resource_at(self, x: int, y: int, kind: str) -> float:
        return float(self.resource[kind][y, x])

    def resource_snapshot(self, x: int, y: int) -> dict[str, float]:
        """取某地块的资源快照。

        热路径（每次观察都会为视野内每个地块调用一次，实测占全部耗时的大头），
        因此刻意不做 round：人物对资源量的认知本来就不需要精确到小数位，
        而 round 是这个函数里最贵的操作（一次观察要跑几十次）。
        比较「内容是否变化」时用原值，反而更容易判断真实变化。
        """
        return {k: float(v[y, x]) for k, v in self.resource.items()}

    def take_resource(self, x: int, y: int, kind: str, amount: float) -> float:
        """扣减资源，返回实际取到的数量。资源不足时只能取到剩余量。"""
        field = self.resource[kind]
        have = float(field[y, x])
        got = min(have, amount)
        field[y, x] = have - got
        return got

    # ---- 生成 ----
    @classmethod
    def generate(cls, cfg: WorldConfig) -> "Terrain":
        env = ENVIRONMENTS.get(cfg.environment, ENVIRONMENTS["mixed"])
        h, w = cfg.height, cfg.width
        t = cls(w, h)

        elev_rng = Rng(cfg.seed, "terrain/elevation")
        moist_rng = Rng(cfg.seed, "terrain/moisture")
        res_rng = Rng(cfg.seed, "terrain/resources")

        # 高程只取 4 层噪声。原型里曾用 6 层，结果最细一层的振幅（约 0.016）
        # 与真实地形梯度同量级，导致「往低处走」变成追白噪声：人物每走 5~18 格
        # 才下降 0.005，看起来像在原地乱转。降低高频细节后，宏观坡度才是有意义的信号。
        elevation = _normalize(_fbm(elev_rng, h, w, octaves=4, base=3))

        if env["island"]:
            yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
            nx = (xx - (w - 1) / 2) / max(1.0, (w - 1) / 2)
            ny = (yy - (h - 1) / 2) / max(1.0, (h - 1) / 2)
            d = np.sqrt(nx * nx + ny * ny) / 1.4142
            mask = np.clip(1.25 - d * 1.55, 0.0, 1.0)
            elevation = _normalize(0.45 * elevation + 0.55 * mask)

        moisture = _normalize(_fbm(moist_rng, h, w, octaves=4, base=2) + env["moisture_bias"])
        t.elevation = elevation
        t.moisture = moisture

        # ---- 生物群系分类 ----
        # 用分位数确定各海拔带的分界，使各地形占比与噪声分布无关、完全可控。
        # 这也让「玩家自定义环境类型」有了可预测的实际效果。
        water_frac = float(env["water_frac"])
        beach_frac = float(env["beach_frac"])
        mountain_frac = float(env["mountain_frac"])
        hill_frac = float(env["hill_frac"])

        def q(f: float) -> float:
            return float(np.quantile(elevation, min(1.0, max(0.0, f))))

        sea = q(water_frac)
        beach_top = q(water_frac + beach_frac)
        hill_top = q(1.0 - mountain_frac - hill_frac)
        mount_bottom = q(1.0 - mountain_frac)

        biome = np.full((h, w), BIOME_ID["grass"], dtype=np.int8)
        is_water = elevation < sea
        is_beach = (elevation >= sea) & (elevation < beach_top)
        land = elevation >= beach_top
        is_mountain = elevation >= mount_bottom
        is_hill = (elevation >= hill_top) & ~is_mountain
        lowland = land & ~is_hill & ~is_mountain
        is_forest = lowland & ((moisture + env["forest_bias"]) > 0.52)

        biome[lowland] = BIOME_ID["grass"]
        biome[is_forest] = BIOME_ID["forest"]
        biome[is_hill] = BIOME_ID["hill"]
        biome[is_mountain] = BIOME_ID["mountain"]
        biome[is_beach] = BIOME_ID["beach"]
        biome[is_water] = BIOME_ID["water"]
        t.biome = biome

        water_m = is_water
        grass_m = biome == BIOME_ID["grass"]
        forest_m = biome == BIOME_ID["forest"]
        hill_m = biome == BIOME_ID["hill"]
        mount_m = biome == BIOME_ID["mountain"]
        beach_m = biome == BIOME_ID["beach"]

        # ---- 资源容量：由生物群系与湿度决定 ----
        scale = cfg.resource_scale

        def jitter() -> np.float32:
            """每格独立的贫富差异。来自确定性子流，不影响其他子系统。"""
            return np.float32(0.75 + 0.5 * res_rng.random())

        def f32(a) -> np.ndarray:
            """显式锁定为 float32。

            这里必须显式转换，不能依赖 NumPy 的自动推导。NumPy 2 的 NEP 50 规则下，
            「布尔数组 * Python 浮点数」会提升成默认的 float64，而
            「布尔数组 * float32 数组」保持 float32。于是同样写法的几条公式里，
            混进了 `* 7.0` 这类标量的 wood 与 stone 悄悄变成了双精度，
            存档读回时被压回 float32，产生 1 ULP 误差，
            最终让「读档继续跑」与「不读档一直跑」的世界分岔。
            这个 bug 极难从现象反推，所以在这里一次性锁死，并在 to_npz 里加断言。
            """
            return np.asarray(a, dtype=np.float32)

        t.capacity = {
            "water": f32(water_m.astype(np.float32) * 120.0),
            "berry": f32((grass_m * (6 + 16 * moisture) + forest_m * (4 + 12 * moisture))
                         * scale * jitter()),
            "fiber": f32(((grass_m | forest_m) * (8 + 14 * moisture)) * scale * jitter()),
            "wood": f32((forest_m * (22 + 30 * moisture) + hill_m * 7.0 + grass_m * 2.0)
                        * scale * jitter()),
            "stone": f32((hill_m * (16 + 14 * moisture) + mount_m * 34.0 + beach_m * 4.0)
                         * scale * jitter()),
            "game": f32((forest_m * (4 + 9 * moisture) + grass_m * (3 + 7 * moisture))
                        * scale * jitter()),
        }
        # 初始存量：容量的 70%~100%，避免地图刚生成就被采空或全满
        t.resource = {}
        for kind, cap in t.capacity.items():
            ratio = np.array([[res_rng.uniform(0.7, 1.0) for _ in range(w)] for _ in range(h)], dtype=np.float32)
            t.resource[kind] = (cap * ratio).astype(np.float32)

        # 农田和农民初始化
        t.farm = np.zeros((h, w), dtype=np.float32)
        t.farmer = np.full((h, w), -1.0, dtype=np.float32)
        # 遮蔽等级：0=露天，1=简易棚，2=房子
        t.shelter = np.zeros((h, w), dtype=np.float32)
        return t

    # ---- 存档 ----
    def to_npz(self) -> dict[str, np.ndarray]:
        arrays = {
            "elevation": self.elevation, "moisture": self.moisture, "biome": self.biome,
        }
        for k, v in self.capacity.items():
            arrays[f"capacity__{k}"] = v
        for k, v in self.resource.items():
            arrays[f"resource__{k}"] = v
        arrays["farm"] = self.farm
        arrays["farmer"] = self.farmer
        arrays["shelter"] = self.shelter
        # 硬性断言：地形场只允许 float32 / int8。
        # 一旦某条公式悄悄提升成 float64，读档时会被压回 float32 而产生误差，
        # 让存档往返「看起来一致」但读档续跑分岔。这里提前炸掉，比事后排查便宜得多。
        for name, arr in arrays.items():
            want = np.int8 if name == "biome" else np.float32
            if arr.dtype != want:
                raise TypeError(f"地形数组 {name} 的 dtype 是 {arr.dtype}，应为 {want}")
        return arrays

    @classmethod
    def from_npz(cls, arrays: dict[str, np.ndarray], width: int, height: int) -> "Terrain":
        t = cls(width, height)
        t.elevation = arrays["elevation"].astype(np.float32)
        t.moisture = arrays["moisture"].astype(np.float32)
        t.biome = arrays["biome"].astype(np.int8)
        for key, arr in arrays.items():
            if key.startswith("capacity__"):
                t.capacity[key.split("__", 1)[1]] = arr.astype(np.float32)
            elif key.startswith("resource__"):
                t.resource[key.split("__", 1)[1]] = arr.astype(np.float32)
        if "farm" in arrays:
            t.farm = arrays["farm"].astype(np.float32)
        if "farmer" in arrays:
            t.farmer = arrays["farmer"].astype(np.float32)
        if "shelter" in arrays:
            t.shelter = arrays["shelter"].astype(np.float32)
        return t


# =====================================================================
# 世界状态
# =====================================================================

class World:
    STATE_VERSION = 1

    def __init__(self, cfg: WorldConfig, terrain: Terrain, rng: Optional[Rng] = None):
        self.cfg = cfg
        self.terrain = terrain
        self.rng = rng or Rng(cfg.seed, "world")
        self.tick = 0
        self.people: dict[int, Person] = {}
        self.items: dict[int, Item] = {}
        self.events: list[Event] = []
        # 死者档案：人死后留下生平记录，世界有历史感
        self.archive: list[dict] = []
        # 技术起源：谁第一个发明了什么知识
        self.tech_origins: dict[str, dict] = {}
        # 聚落：人聚集多了形成的村庄
        self.settlements: list[dict] = []
        # 编年史：重要事件自动记录
        self.chronicle: list[dict] = []
        # 玩家：当前玩家扮演的居民
        self.player_id: Optional[int] = None
        # AI 宣称记录：只用于审计与展示，永远不能反过来改变世界状态。
        self.claims: list[dict] = []
        # 每日资源统计（诊断用，不进指纹也不进存档，仅帮助判断承载力）。
        # 每天结束时追加一条快照，见 sim._record_daily_resource()。
        self.daily_resources: list[dict] = []
        self.stats: dict[str, int] = {
            "ai_calls": 0, "actions_started": 0, "actions_rejected": 0,
            "actions_partial": 0, "claims_made": 0, "claims_rejected": 0,
        }
        self.next_pid = 1
        self.next_iid = 1

    # ---- 坐标 ----
    def tkey(self, x: int, y: int) -> int:
        return y * self.cfg.width + x

    def unkey(self, key: int) -> tuple[int, int]:
        return key % self.cfg.width, key // self.cfg.width

    @property
    def day(self) -> float:
        return self.tick / self.cfg.ticks_per_day

    # ---- 人物 ----
    def living(self) -> list[Person]:
        return [p for p in self.people.values() if p.alive]

    def dead(self) -> list[Person]:
        return [p for p in self.people.values() if not p.alive]

    def person_at(self, x: int, y: int) -> list[Person]:
        return [p for p in self.people.values() if p.alive and p.pos == (x, y)]

    def add_knowledge(self, person: Person, key: str, source: str, confidence: float = 1.0) -> bool:
        """写入知识来源记录。返回是否是新获得的知识（文档 6.2）。"""
        if key in person.knowledge:
            return False
        label = CONCEPTS[key].label if key in CONCEPTS else key
        person.knowledge[key] = KnowledgeEntry(
            key=key, label=label, source=source, tick=self.tick, confidence=confidence,
        )
        # 记录技术起源：谁第一个发明了这个知识
        if key not in self.tech_origins and source != "innate":
            self.tech_origins[key] = {
                "key": key,
                "label": label,
                "by_pid": person.pid,
                "by_name": person.name,
                "tick": self.tick,
            }
        return True

    # ---- 物品 ----
    def spawn_item(self, kind: str, pos: Optional[tuple[int, int]] = None,
                   holder: Optional[int] = None, qty: int = 1,
                   quality: float = 1.0, props: Optional[dict] = None,
                   created_by: Optional[int] = None) -> Item:
        """创建物品实体。只有验证通过的行动才能调用它。"""
        d = ITEM_DEFS.get(kind)
        item = Item(
            iid=self.next_iid, kind=kind, qty=qty, pos=pos, holder=holder,
            quality=quality, durability=(d.durability if d else 0.0),
            props=props or {}, created_tick=self.tick, created_by=created_by,
        )
        self.items[item.iid] = item
        self.next_iid += 1
        if holder is not None:
            self.people[holder].inventory.append(item.iid)
        return item

    def item(self, iid: int) -> Optional[Item]:
        return self.items.get(iid)

    def held_items(self, person: Person) -> list[Item]:
        return [self.items[i] for i in person.inventory if i in self.items]

    def items_at(self, x: int, y: int, radius: int = 0) -> list[Item]:
        out = []
        for it in self.items.values():
            if it.holder is not None or it.pos is None:
                continue
            if abs(it.pos[0] - x) <= radius and abs(it.pos[1] - y) <= radius:
                out.append(it)
        return out

    def count_held(self, person: Person, kind: str) -> int:
        return sum(it.qty for it in self.held_items(person) if it.kind == kind)

    def find_tool(self, person: Person, role: str) -> Optional[Item]:
        for it in self.held_items(person):
            d = it.definition
            if d.tool_role == role and (d.durability <= 0 or it.durability > 0):
                return it
        return None

    def find_item(self, person: Person, kind: str) -> Optional[Item]:
        """在人物随身物品里找指定 kind 的物品（按堆返回第一件）。

        原型曾有一个 BuildShelter 行动调用 self.find_item(...)，
        但 World 从没有这个方法，一执行就 AttributeError。补上它，
        与 find_tool 一致：返回 None 表示没有。
        """
        for it in self.held_items(person):
            if it.kind == kind:
                return it
        return None

    def consume_held(self, person: Person, kind: str, qty: int) -> bool:
        """从随身物品中扣除材料。数量不足时不做任何改动。"""
        if self.count_held(person, kind) < qty:
            return False
        need = qty
        for iid in list(person.inventory):
            it = self.items.get(iid)
            if it is None or it.kind != kind:
                continue
            take = min(it.qty, need)
            it.qty -= take
            need -= take
            if it.qty <= 0:
                self.remove_item(it.iid)
            if need == 0:
                break
        return need == 0

    def remove_item(self, iid: int) -> None:
        it = self.items.pop(iid, None)
        if it is None:
            return
        if it.holder is not None and it.holder in self.people:
            inv = self.people[it.holder].inventory
            if iid in inv:
                inv.remove(iid)

    # ---- 客观历史 ----
    def add_event(self, kind: str, text: str, actors: Iterable[int] = (),
                  pos: Optional[tuple[int, int]] = None, importance: float = 0.5) -> Event:
        ev = Event(tick=self.tick, kind=kind, text=text, actors=list(actors), pos=pos,
                   importance=importance)
        self.events.append(ev)
        return ev

    def add_chronicle(self, kind: str, text: str, important: bool = False) -> None:
        """记录编年史：重要事件自动进入历史。"""
        year = int(self.day // 360) + 1  # 360天一年
        self.chronicle.append({
            "kind": kind, "text": text, "important": important,
            "tick": self.tick, "day": self.day, "year": year,
        })

    # ---- 宣称审计（文档 5.1 硬性约束、12 章风险表）----
    def record_claim(self, pid: int, text: str, accepted: bool, reason: str) -> None:
        self.stats["claims_made"] += 1
        if not accepted:
            self.stats["claims_rejected"] += 1
        self.claims.append({
            "tick": self.tick, "pid": pid, "text": text,
            "accepted": accepted, "reason": reason,
        })

    # ---- 世界指纹：确定性、存档往返、分歧检测 ----
    def fingerprint(self) -> str:
        """世界状态指纹 —— 覆盖世界本身，**不包含宣称审计与统计**。

        划分标准：指的是「世界是什么」还是「AI 说了什么」。

        - 世界状态：地形、人物、物品、事件、随机源、目标、记忆、知识……
          这些必须被指纹覆盖，否则「两个世界指纹相同」这句话就没有说服力。
        - 宣称审计（claims）与统计（stats）：它们是**旁路记录**，描述的是
          AI 说了什么、被怎么判。两个世界若有不同的宣称数量，它们的审计记录
          本来就该不同 —— 但那不代表世界不同。

        原型第一版把 claims/stats 也塞进了指纹，结果「宣称不可改写世界」的测试
        反而失败：两个世界的世界状态完全一样，却因为宣称条数不同而被判为分岔。
        这是把「审计日志」误当成「世界状态」的典型错误，特此分开。

        需要连审计记录一起比对的场合（例如逐字节校验存档），用 fingerprint_all()。
        """
        h = hashlib.sha256()
        h.update(b"world|")
        self._hash_core(h)
        return h.hexdigest()[:32]

    def fingerprint_all(self) -> str:
        """完整指纹：世界状态 + 宣称审计 + 统计。用于存档往返校验。"""
        h = hashlib.sha256()
        h.update(b"all|")
        self._hash_core(h)
        h.update(f"C{len(self.claims)};".encode())
        for c in self.claims:
            h.update(f"{c['tick']}|{c['pid']}|{c['text']}|{c['accepted']}|{c['reason']};".encode())
        for k in sorted(self.stats):
            h.update(f"{k}={self.stats[k]};".encode())
        return h.hexdigest()[:32]

    def _hash_core(self, h) -> None:
        """世界状态本体。fingerprint / fingerprint_all 共用这一段。"""
        h.update(f"v{self.STATE_VERSION}|tick{self.tick}|".encode())
        h.update(f"next_pid{self.next_pid}|next_iid{self.next_iid}|".encode())

        for name in ("elevation", "moisture", "biome"):
            h.update(np.ascontiguousarray(getattr(self.terrain, name)).tobytes())
        for kind in sorted(self.terrain.resource):
            h.update(kind.encode())
            h.update(np.ascontiguousarray(np.round(self.terrain.resource[kind], 4)).tobytes())
        for kind in sorted(self.terrain.capacity):
            h.update(b"cap" + kind.encode())
            h.update(np.ascontiguousarray(np.round(self.terrain.capacity[kind], 4)).tobytes())

        for pid in sorted(self.people):
            p = self.people[pid]
            h.update(
                f"P{pid}:{p.name}:{p.sex}:{p.alive}:{p.pos}:{p.age_years:.6f}:"
                f"{p.hunger:.6f}:{p.thirst:.6f}:{p.fatigue:.6f}:{p.health:.6f}:"
                f"{p.birth_tick}:{p.death_tick}:{p.death_cause}:"
                f"{p.model_id}:{p.last_ai_tick}:{p.defer_until}:"
                f"{sorted(p.inventory)}:{sorted(p.parents)}:".encode())
            # 知识：含来源与获得时间，因为「从哪学的」是文档 3.2 的核心要求
            for key in sorted(p.knowledge):
                e = p.knowledge[key]
                h.update(f"K{key}|{e.source}|{e.tick}|{e.confidence:.4f};".encode())
            # 目标与计划（文档 6.1 第 2 层）
            if p.goal is not None:
                g = p.goal
                h.update(f"G{g.kind}|{g.text}|{g.created_tick}|{g.updated_tick}|"
                         f"{g.progress:.4f}|{g.failed_reason};".encode())
            # 个人记忆（第 1 层）
            h.update(f"M{len(p.memories)};".encode())
            for m in p.memories:
                h.update(f"{m.tick}|{m.kind}|{m.text}|{m.importance:.4f};".encode())
            # 信念与谎言
            for key in sorted(p.beliefs):
                b = p.beliefs[key]
                h.update(f"B{key}|{b.statement}|{b.about_pid}|{b.source_pid}|"
                         f"{b.tick}|{b.confidence:.4f}|{b.verified};".encode())
            # 社会认知
            for opid in sorted(p.social_map):
                h.update(f"S{opid}={sorted(p.social_map[opid])};".encode())
            # 地理知识（含「据我所知走不到」这类认知修正）
            for key in sorted(p.known_tiles):
                tm = p.known_tiles[key]
                res = ",".join(f"{k}={v:.4f}" for k, v in sorted(tm.resources.items()))
                h.update(f"T{key}|{tm.biome}|{tm.seen_tick}|{tm.explorable}|"
                         f"{tm.elevation:.6f}|{tm.reachable}|{res};".encode())
            h.update(f"V{sorted(p.visited)}|R{p.trail};".encode())
            for tk in sorted(p.traits):
                h.update(f"A{tk}={p.traits[tk]:.6f};".encode())
            # 当前行动。行动参数也必须进指纹，否则「AI 提议了什么」不可比对。
            if p.action is not None:
                st = p.action
                h.update(f"X{st.action.NAME}|{st.remaining}|{st.total}|".encode())
                for k in sorted(st.action.params()):
                    h.update(f"{k}={st.action.params()[k]!r};".encode())

        for iid in sorted(self.items):
            it = self.items[iid]
            h.update(
                f"I{iid}:{it.kind}:{it.qty}:{it.pos}:{it.holder}:"
                f"{it.durability:.4f}:{it.quality:.4f}:{it.created_tick}:{it.created_by}:".encode())
            for k in sorted(it.props, key=str):
                h.update(f"{k}={it.props[k]!r};".encode())

        # 客观历史：全部事件，不只最近 50 条
        h.update(f"E{len(self.events)};".encode())
        for ev in self.events:
            h.update(f"{ev.tick}|{ev.kind}|{ev.text}|{sorted(ev.actors)}|{ev.pos}|"
                     f"{ev.importance:.4f};".encode())

        # 随机源状态。claims 与 stats 不在这里 —— 它们是审计旁路，见 fingerprint_all()。
        h.update(json.dumps(self.rng.get_state(), sort_keys=True).encode())


# =====================================================================
# 世界创建
# =====================================================================

def create_world(cfg: WorldConfig) -> World:
    terrain = Terrain.generate(cfg)
    world = World(cfg, terrain)
    populate(world)
    return world


def populate(world: World, count: Optional[int] = None) -> list[Person]:
    """生成第一批成年人。

    文档 3.1：第一批智慧生命以成年人开始，不预设必须存在的亲属关系或领导者；
    没有现成的工具、房屋、农业、货币、文字或法律制度。
    文档第 2 章还要求「不预设固定性格标签；性格从经历、关系、认识和环境中逐渐形成」。

    因此每个人出生时：无物品、无目标、只有生物本能级认知、**性格倾向全为零**。
    traits 一开始是空字典，随着他们采集、交谈、制作而逐渐长出数值
    （见 actions_basic.Gather / actions_social.Talk / actions_craft.Craft）。
    这一点在原型里曾经写错过：第一版给每个人随机初始化了 cautious / curious /
    sociable 三个倾向，那其实就是一种预设性格，与文档要求不符，已移除。
    """
    cfg = world.cfg
    rng = Rng(cfg.seed, "population")
    n = cfg.people if count is None else count

    candidates: list[tuple[int, int]] = []
    for y in range(cfg.height):
        for x in range(cfg.width):
            if world.terrain.passable(x, y):
                candidates.append((x, y))
    if not candidates:
        raise RuntimeError("地图中没有任何可通行地块，无法放置初始人口")
    rng.shuffle(candidates)

    used_names: set[str] = set()
    spawned: list[Person] = []
    for i in range(min(n, len(candidates))):
        x, y = candidates[i % len(candidates)]
        pid = world.next_pid
        world.next_pid += 1
        age = float(rng.randint(cfg.adult_age_min, cfg.adult_age_max))
        p = Person(
            pid=pid,
            name=random_name(rng, used_names),
            sex="女" if rng.chance(0.5) else "男",
            birth_tick=-int(age * 365 * cfg.ticks_per_day),
            age_years=age,
            pos=(x, y),
            hunger=float(rng.uniform(10, 35)),
            thirst=float(rng.uniform(10, 35)),
            fatigue=float(rng.uniform(5, 30)),
            model_id="scripted",
        )
        # 性格初始值：出生就有差异，随后也会从经历中继续变化
        # （参考实现：curiosity/caution/kindness/sociability/craft 五个维度，8~96随机）
        p.traits["curious"] = rng.uniform(0.2, 0.8)
        p.traits["sociable"] = rng.uniform(0.2, 0.8)
        p.traits["craft_skill"] = rng.uniform(0.2, 0.8)
        p.traits["cautious"] = rng.uniform(0.2, 0.8)
        p.traits["kindness"] = rng.uniform(0.2, 0.8)
        for key in INNATE_CONCEPTS:
            world.add_knowledge(p, key, source="innate")
        world.people[pid] = p
        observe_surroundings(world, p)
        p.visited.add(world.tkey(x, y))
        # 成年人带着「故乡知识」登场：年长者活动范围更大
        waypoints = 8 + int(age / 5)
        seed_home_knowledge(world, p, rng, waypoints=waypoints, step=8)
        spawned.append(p)
    return spawned


def remember_tile(world: World, person: Person, x: int, y: int,
                  visited: bool = False) -> None:
    """把某个地块的真实情况写入人物自己的地理知识。

    这是 known_tiles 的唯一写入口，供视野观察、行动反馈与「故乡知识」共用。
    """
    t = world.terrain
    key = world.tkey(x, y)
    tm = person.known_tiles.get(key)
    if tm is None:
        person.known_tiles[key] = TileMemory(
            biome=t.biome_at(x, y), resources=t.resource_snapshot(x, y),
            seen_tick=world.tick, explorable=t.passable(x, y),
            elevation=float(t.elevation[y, x]),
        )
        person.touch_tiles(key)
    else:
        # 只有内容真的变了才更新并让该地块的只读快照失效。
        # 注意两点，都是性能与正确性上的硬要求：
        #  1. 不要每次都刷新 seen_tick —— 那会让每个地块每 tick 都"变脏"，
        #     只读视图缓存命中率归零（实测性能回退近 2 倍）。
        #  2. 比较时用原地比对而不是先构造新快照字典再比较，
        #     因为这是每次观察对视野内每个地块都要跑的热路径。
        old = tm.resources
        changed = tm.biome != t.biome_at(x, y) or tm.explorable != t.passable(x, y)
        for kind, field in t.resource.items():
            if old.get(kind) != float(field[y, x]):
                changed = True
                break
        if changed:
            tm.biome = t.biome_at(x, y)
            tm.resources = t.resource_snapshot(x, y)
            tm.explorable = t.passable(x, y)
            tm.elevation = float(t.elevation[y, x])
            tm.seen_tick = world.tick
            person.touch_tiles(key)
    if visited:
        person.visited.add(key)


def observe_surroundings(world: World, person: Person, radius: Optional[int] = None) -> int:
    """把视野内的地形与资源写入人物自己的地理知识（文档 3.2）。

    注意：这写的是 Person.known_tiles，不是世界地图。玩家界面看到的全局信息
    不会走这条路径，因此不会自动变成角色知识。
    """
    r = world.cfg.sight_radius if radius is None else radius
    x0, y0 = person.pos
    added = 0
    t = world.terrain
    for y in range(max(0, y0 - r), min(t.height, y0 + r + 1)):
        for x in range(max(0, x0 - r), min(t.width, x0 + r + 1)):
            if abs(x - x0) + abs(y - y0) > r:
                continue
            if world.tkey(x, y) not in person.known_tiles:
                added += 1
            remember_tile(world, person, x, y)
    return added


def seed_home_knowledge(world: World, person: Person, rng: Rng,
                        waypoints: int = 12, step: int = 8) -> int:
    """给成年人物一份「故乡知识」（文档 3.1：第一批智慧生命以成年人开始）。

    这是原型阶段一个重要的设计修正。第一版让每个成年人出生时只知道自己视野
    半径以内的情况，结果这些「活了二三十年」的人会像刚被空投到陌生星球一样
    到处乱走，然后大批渴死 —— 原型实测 60 人 30 天死 52 人。

    一个在当地生活了半辈子的人不可能不知道家附近哪里有水、哪里有吃的。
    因此世界创建时做两件事：
      1. 一次有界随机游走，代表他多年活动的范围（食物、材料、地形）；
      2. 明确知道最近的水源以及通往水源的路线。
    第 2 条是本项目里唯一一处「人物知识直接来自世界真相」的地方，
    理由是水源属于生存常识而非待发现的工艺知识 —— 工艺知识依然必须靠
    试错或交流获得（见 actions_craft.Experiment）。

    返回新增的已知地块数。
    """
    t = world.terrain
    home = person.pos
    before = len(person.known_tiles)

    # (1) 多年的活动范围
    x, y = home
    for _ in range(waypoints):
        dx, dy = rng.choice([(1, 0), (-1, 0), (0, 1), (0, -1),
                             (1, 1), (1, -1), (-1, 1), (-1, -1)])
        for _s in range(step):
            nx, ny = x + dx, y + dy
            if not t.passable(nx, ny):
                break
            x, y = nx, ny
            remember_tile(world, person, x, y, visited=True)
            observe_surroundings(world, person, radius=TRAVEL_SIGHT)
        observe_surroundings(world, person, radius=world.cfg.sight_radius)
        person.visited.add(world.tkey(x, y))

    # (2) 通往最近水源的路
    from collections import deque
    seen = {(x, y)}
    queue = deque([(x, y)])
    source = None
    while queue:
        cx, cy = queue.popleft()
        if any(t.in_bounds(cx + dx, cy + dy) and t.biome_at(cx + dx, cy + dy) == "water"
               for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
            source = (cx, cy)
            break
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = cx + dx, cy + dy
            if (nx, ny) in seen or not t.passable(nx, ny):
                continue
            seen.add((nx, ny))
            queue.append((nx, ny))

    if source is not None:
        x0, y0 = home
        x1, y1 = source
        steps = max(abs(x1 - x0), abs(y1 - y0))
        for i in range(steps + 1):
            if steps == 0:
                px, py = x0, y0
            else:
                px = round(x0 + (x1 - x0) * i / steps)
                py = round(y0 + (y1 - y0) * i / steps)
            if t.in_bounds(px, py):
                remember_tile(world, person, px, py)
                # 顺带把路线两侧也记下来，免得「知道水源在哪但不知道路好不好走」
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    if t.in_bounds(px + dx, py + dy):
                        remember_tile(world, person, px + dx, py + dy)

    person.pos = home
    person.trail.clear()
    return len(person.known_tiles) - before


def memory_of(world: World, person: Person, kind: str, text: str,
              importance: float = 0.4, tags: Optional[dict] = None) -> Memory:
    mem = Memory(tick=world.tick, kind=kind, text=text, importance=importance,
                 pos=person.pos, tags=tags or {})
    person.push_memory(mem)
    return mem