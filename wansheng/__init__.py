# -*- coding: utf-8 -*-
"""《万物生》阶段一原型 · 包入口。

设计文档 V0.2 第 10 章要求：世界模拟逻辑应尽量与具体界面和模型提供商解耦。
本包的分层对应关系：

    文档模块            →  原型模块
    世界状态数据库        →  world.py
    自然与生命模拟器      →  sim.py
    行动验证器            →  actions.py
    AI 调度器             →  ai.py (AiScheduler)
    模型适配层            →  ai.py (ModelAdapter / LLMBrain)
    记忆与历史服务        →  model.py + world.py
    存档与版本管理        →  persist.py
    游戏界面              →  observe.py + cli.py

阶段一不实现：图形界面、批量模拟、历史跳跃、出生与投胎。
但接口位置已经留好（见 sim.py 的 LOD 注释与 world.py 的 region 预留）。
"""

__all__ = ["__version__", "ROOT", "RUNS_DIR"]
__version__ = "0.1.0-stage1"

from pathlib import Path

# 任务工作区根目录（包的上一级）。所有运行产物都写在这里，不写系统临时目录。
ROOT = Path(__file__).resolve().parent.parent
RUNS_DIR = ROOT / "runs"