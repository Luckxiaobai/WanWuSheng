# -*- coding: utf-8 -*-
"""世界创建参数。

对应设计文档 3.1「创建世界时的设置」：世界大小、初始人口、环境类型、
具体地形、自然资源、初始人物、初始文明。第一版优先实现有限地图。
"""
from __future__ import annotations

from dataclasses import dataclass, asdict, field


# 环境类型 → 地形生成参数。文档 3.1 要求「具体类型清单可以在开发中扩展」。
#
# 这里用**占比**而不是绝对海拔来划分地形。原因是一个原型阶段踩到的坑：
# 分形噪声叠加多层之后，数值会向均值集中（中心极限），用固定的绝对海平面去切，
# 只能切出极小的水域（实测 64×64 地图只有 3.2% 是水，出生点到水的平均距离 29 格）。
# 改成按分位数取阈值后，各地形的占比就完全可控，与噪声分布无关。
ENVIRONMENTS: dict[str, dict] = {
    "island":    {"water_frac": 0.42, "beach_frac": 0.03, "mountain_frac": 0.04, "hill_frac": 0.12,
                  "moisture_bias": 0.10, "forest_bias": 0.15, "island": True},
    "forest":    {"water_frac": 0.10, "beach_frac": 0.02, "mountain_frac": 0.04, "hill_frac": 0.14,
                  "moisture_bias": 0.25, "forest_bias": 0.30, "island": False},
    "grassland": {"water_frac": 0.07, "beach_frac": 0.02, "mountain_frac": 0.03, "hill_frac": 0.10,
                  "moisture_bias": -0.15, "forest_bias": -0.20, "island": False},
    "mountain":  {"water_frac": 0.08, "beach_frac": 0.01, "mountain_frac": 0.18, "hill_frac": 0.26,
                  "moisture_bias": 0.00, "forest_bias": -0.05, "island": False},
    "mixed":     {"water_frac": 0.15, "beach_frac": 0.02, "mountain_frac": 0.07, "hill_frac": 0.18,
                  "moisture_bias": 0.00, "forest_bias": 0.00, "island": False},
}


# =====================================================================
# 季节系统（360 天一年，90 天一季）
# =====================================================================
# 放在 config.py 而不是 sim.py，因为 ai.py（决策层）和 sim.py（模拟层）都要用；
# 放这里能避免 ai ↔ sim 的循环导入。
DAYS_PER_YEAR = 360
SEASON_LEN = 90
SEASON_NAMES = ("春", "夏", "秋", "冬")


def season_index(day: float) -> int:
    """根据天数返回季节索引：0=春, 1=夏, 2=秋, 3=冬。"""
    return int((day % DAYS_PER_YEAR) // SEASON_LEN)


def season_name(day: float) -> str:
    return SEASON_NAMES[season_index(day)]


def year_of(day: float) -> int:
    return int(day // DAYS_PER_YEAR) + 1


@dataclass
class WorldConfig:
    """世界创建的初始条件。全部进入存档，读档后必须完全一致。"""

    width: int = 64
    height: int = 64
    seed: int = 20261017
    people: int = 60
    environment: str = "mixed"

    # 初始人物：文档 3.1 要求「第一批智慧生命以成年人开始」。
    adult_age_min: int = 18
    adult_age_max: int = 42

    # 时间：1 tick = 1 游戏小时。文档 8.1 的时间控制建立在此之上。
    ticks_per_day: int = 24

    # 精度：文档 8.2 混合模拟精度。阶段一只有单一精度，字段先留位。
    lod_enabled: bool = False

    # 认知：文档 3.2，人物视野半径（格）。
    # 原型调参记录：从 6 提到 8 之后，「找不到水而脱水」的死亡从 27/60 降到个位数 ——
    # 视野半径直接决定人物能不能发现远处的湖泊，是生存平衡里最敏感的旋钮。
    sight_radius: int = 8

    # 资源：整体缩放，用于性能与玩法调参。
    resource_scale: float = 1.0

    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_dict(cls, d: dict) -> "WorldConfig":
        known = {f for f in cls.__dataclass_fields__}
        return cls(**{k: v for k, v in d.items() if k in known})