# -*- coding: utf-8 -*-
"""标准 unittest 入口。

真正的检查逻辑在 wansheng/selftest.py，这里只是把它接进
`python -m unittest` / pytest 那套发现机制，方便接入 CI。

运行：
    python -m unittest discover -s tests -v
或者直接用原型自带的命令：
    python -m wansheng selftest
"""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from wansheng import actions_basic, actions_craft, actions_social  # noqa: F401,E402  注册行动
from wansheng.selftest import (  # noqa: E402
    check_claims_cannot_change_world, check_death_layering, check_goal_continuity,
    check_knowledge_paths, check_long_run, check_model_failure,
)


class AcceptanceTests(unittest.TestCase):
    """设计文档 12.1「原型测试建议」六条。"""

    def _assert(self, result):
        self.assertTrue(result.ok, f"{result.name}\n  {result.detail}")

    def test_1_goal_and_action_continuity(self):
        """同一人物连续运行多天，目标与行动是否合理衔接。"""
        self._assert(check_goal_continuity())

    def test_2_claims_cannot_change_world(self):
        """AI 声称拥有物品时，世界是否要求实际制造或获得过程。"""
        self._assert(check_claims_cannot_change_world())

    def test_3_knowledge_requires_real_path(self):
        """信息是否只通过实际交流进入对方认知。"""
        self._assert(check_knowledge_paths())

    def test_4_death_layering(self):
        """人物死亡后，个人记忆、世界遗留物和历史事件是否按不同规则处理。"""
        self._assert(check_death_layering())

    def test_5_long_run_consistency_and_persistence(self):
        """长时间推进后人口、资源、年龄和重要事件是否保持合理。"""
        self._assert(check_long_run())

    def test_6_model_failure_resilience(self):
        """模型服务失败时，世界是否能继续运行。"""
        self._assert(check_model_failure())


if __name__ == "__main__":
    unittest.main(verbosity=2)