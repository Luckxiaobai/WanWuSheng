# -*- coding: utf-8 -*-
"""回归测试：把对抗性复核发现并被修复的每一处缺陷钉死。

这个文件的价值不在"通过"，而在**一旦有人改回去就会失败**。
每一条都对应 `docs/实现方案_阶段一.md` 第 4 节与第 11 节里的一个真实缺陷。

运行：
    python -m unittest discover -s tests -v
"""
from __future__ import annotations

import json
import sys
import unittest
import warnings
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from wansheng import actions_basic, actions_craft, actions_social  # noqa: F401,E402
from wansheng.actions import safe_action, start_action  # noqa: E402
from wansheng.ai import build_view, ClaimingBrain, ScriptedBrain, apply_claims, Intent  # noqa: E402
from wansheng.config import WorldConfig  # noqa: E402
from wansheng.model import (  # noqa: E402
    CLAIM_TEXT_LIMIT, GOAL_TEXT_LIMIT, MATERIAL_FORMS, ITEM_DEFS, Memory, RECIPES,
)
from wansheng.persist import load_world, save_world  # noqa: E402
from wansheng.sim import Simulation  # noqa: E402
from wansheng.world import RESOURCE_KINDS, create_world  # noqa: E402

RUNS = Path(__file__).resolve().parent.parent / "runs"


def _world(seed: int = 11, size: int = 32, people: int = 8):
    return create_world(WorldConfig(seed=seed, width=size, height=size, people=people))


# =====================================================================
# 1. 观察视图必须是只读的（否则 AI 可以绕过验证器直接改世界）
# =====================================================================

class ViewIsImmutable(unittest.TestCase):
    """复核缺陷：MappingProxyType 只保护键，不保护值。

    AI 曾可以直接 `view.known_tiles[key].resources['berry'] = 99999`
    改掉人物的地理知识，而且这个改动会随存档持久化。
    """

    def setUp(self):
        self.world = _world()
        self.person = self.world.living()[0]
        self.view = build_view(self.world, self.person)
        self.key = next(iter(self.view.known_tiles))

    def test_tile_cannot_be_mutated(self):
        tm = self.view.known_tiles[self.key]
        with self.assertRaises(Exception):
            tm.reachable = False          # frozen dataclass

    def test_tile_resources_cannot_be_mutated(self):
        tm = self.view.known_tiles[self.key]
        with self.assertRaises(TypeError):
            tm.resources["berry"] = 99999

    def test_tile_map_cannot_gain_or_lose_entries(self):
        with self.assertRaises(TypeError):
            self.view.known_tiles[999999] = None

    def test_scalar_view_fields_cannot_be_mutated(self):
        with self.assertRaises(Exception):
            self.view.hunger = 0.0

    def test_world_unchanged_by_reading_view(self):
        """读视图不应改变世界。"""
        before = self.world.fingerprint()
        for _ in range(3):
            build_view(self.world, self.person)
        self.assertEqual(before, self.world.fingerprint())


# =====================================================================
# 2. 非法模型输出必须变成"被拒绝的行动"，而不是崩溃
# =====================================================================

class MalformedModelOutputDoesNotCrash(unittest.TestCase):
    """复核缺陷：rest{ticks:'six'} / move_to{target:null} 等会让整个模拟抛异常。

    文档 12 章要求「模型输出不稳定 → 状态校验、错误处理；不能让无效输出
    直接修改世界」，因此这些必须被安全拒绝。
    """

    BAD = [
        ("rest", {"ticks": "six"}),
        ("wait", {"ticks": None}),
        ("move_to", {"target": None}),
        ("move_to", {"target": "3,4"}),
        ("move_to", {"target": [1, 2, 3]}),
        ("gather", {"resource": "berry", "pos": "ab"}),
        ("rest", {"ticks": True}),
        ("rest", {"ticks": 3.7}),
        ("no_such_action", {}),
    ]

    def test_bad_params_are_rejected_not_raised(self):
        for name, params in self.BAD:
            with self.subTest(name=name, params=params):
                action, err = safe_action(name, params)
                self.assertIsNone(action)
                self.assertTrue(err)

    def test_good_params_still_work(self):
        good = [
            ("move_to", {"target": [10, 12]}),
            ("rest", {"ticks": "6"}),
            ("wait", {"ticks": 2}),
        ]
        for name, params in good:
            with self.subTest(name=name, params=params):
                action, err = safe_action(name, params)
                self.assertIsNotNone(action, err)

    def test_llm_brain_survives_garbage_action(self):
        """LLMBrain 遇到参数非法的行动时，返回无行动的 Intent，而不是抛异常。"""
        from wansheng.ai import LLMBrain

        class GarbageAdapter:
            def complete(self, system, user, timeout=20.0):
                return json.dumps({"text": "我要休息", "action": {"name": "rest",
                                                                  "params": {"ticks": "six"}}})

        world = _world()
        view = build_view(world, world.living()[0])
        intent = LLMBrain(GarbageAdapter()).decide(view)
        self.assertIsInstance(intent, Intent)
        self.assertIsNone(intent.action)


# =====================================================================
# 3. 存档必须校验自身完整性
# =====================================================================

class SaveFileIsValidated(unittest.TestCase):
    """复核缺陷：load_world 把 fingerprint 写进 meta 却从不核对；

    改 meta 的地图尺寸也能读档成功，之后世界在"索引越界"与"读错格子"之间静默运行。
    """

    @classmethod
    def setUpClass(cls):
        cls.world = _world(seed=21, size=24, people=6)
        Simulation(cls.world, {"default": ScriptedBrain(width=24)}).run_days(1)
        cls.good = save_world(cls.world, RUNS / "_regress_good.save.zip")

    def _tampered(self, mutate_meta=None, mutate_state=None, name="_regress_bad.save.zip"):
        import io
        import zipfile
        out = RUNS / name
        with zipfile.ZipFile(self.good, "r") as src:
            meta = json.loads(src.read("meta.json").decode("utf-8"))
            state = json.loads(src.read("state.json").decode("utf-8"))
            terrain = src.read("terrain.npz")
        if mutate_meta:
            mutate_meta(meta)
        if mutate_state:
            mutate_state(state)
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as dst:
            dst.writestr("meta.json", json.dumps(meta, ensure_ascii=False))
            dst.writestr("state.json", json.dumps(state, ensure_ascii=False))
            dst.writestr("terrain.npz", terrain)
        out.write_bytes(buf.getvalue())
        return out

    @staticmethod
    def _set_hunger(state, value: float) -> None:
        """把所有人的 hunger 改成 value。

        存档里 dict 编码成 {"__t": "dict", "v": [[k, v], ...]}，
        所以 people 是 [[pid, {"__t":"dc", ...}], ...]。
        注意：标量字段存的就是裸值（不是 {"v": ...} 包装），只有 tuple/set/dict/dataclass
        才带 __t 包装 —— 这一点很容易写错，写错的结果就是改动静默失效。
        """
        changed = 0
        for _pid, enc in state["people"]["v"]:
            if "hunger" in enc["f"]:
                enc["f"]["hunger"] = float(value)
                changed += 1
        if changed == 0:
            raise AssertionError("没有找到任何 hunger 字段，测试夹具本身失效了")

    def test_good_save_roundtrips(self):
        restored = load_world(self.good)
        self.assertEqual(self.world.fingerprint(), restored.fingerprint())

    def test_tampered_state_is_detected(self):
        bad = self._tampered(mutate_state=lambda s: self._set_hunger(s, 99.0))
        with self.assertRaises(ValueError):
            load_world(bad)

    def test_wrong_map_size_is_detected(self):
        def shrink(meta):
            meta["config"]["width"] = 16
            meta["config"]["height"] = 16

        bad = self._tampered(mutate_meta=shrink)
        with self.assertRaises(ValueError):
            load_world(bad)

    def test_strict_false_allows_loading_but_warns(self):
        bad = self._tampered(mutate_state=lambda s: self._set_hunger(s, 88.0),
                             name="_regress_lenient.save.zip")
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            world = load_world(bad, strict=False)
        self.assertTrue(world.people)
        self.assertTrue(any("指纹" in str(w.message) for w in caught))


# =====================================================================
# 4. 指纹必须覆盖全部世界状态（否则"指纹相同"说明不了任何事）
# =====================================================================

class FingerprintCoversWorldState(unittest.TestCase):
    """复核缺陷：改 memories / beliefs / known_tiles / goal / action 都不改变指纹。

    那意味着当时「两个世界指纹一致」这句话并不能支撑「宣称不能改写世界」。
    """

    def setUp(self):
        self.world = _world(seed=31)
        self.person = self.world.living()[0]

    def _differs(self, mutate):
        before = self.world.fingerprint()
        mutate()
        return before != self.world.fingerprint()

    def test_covers_memories(self):
        self.assertTrue(self._differs(
            lambda: self.person.push_memory(Memory(tick=1, kind="x", text="新记忆"))))

    def test_covers_known_tiles(self):
        def mutate():
            key = next(iter(self.person.known_tiles))
            self.person.known_tiles[key].resources["berry"] = 12345.0
        self.assertTrue(self._differs(mutate))

    def test_covers_tile_reachability_flag(self):
        def mutate():
            key = next(iter(self.person.known_tiles))
            self.person.known_tiles[key].reachable = False
        self.assertTrue(self._differs(mutate))

    def test_covers_goal(self):
        from wansheng.model import Goal
        self.assertTrue(self._differs(
            lambda: setattr(self.person, "goal", Goal(kind="k", text="t", created_tick=0))))

    def test_covers_beliefs(self):
        from wansheng.model import Belief
        self.assertTrue(self._differs(
            lambda: self.person.beliefs.__setitem__(
                "k", Belief(statement="s", about_pid=None, source_pid=None, tick=0))))

    def test_covers_traits(self):
        self.assertTrue(self._differs(lambda: self.person.traits.__setitem__("curious", 0.5)))

    def test_covers_current_action(self):
        from wansheng.actions import start_action
        from wansheng.actions_basic import Rest
        self.person.fatigue = 10.0

        def mutate():
            ok, _ = start_action(self.world, self.person, Rest(ticks=3))
            self.assertTrue(ok)
        self.assertTrue(self._differs(mutate))

    def test_covers_items_and_events(self):
        self.assertTrue(self._differs(
            lambda: self.world.spawn_item("stone", pos=self.person.pos)))
        self.assertTrue(self._differs(
            lambda: self.world.add_event("x", "y", actors=[self.person.pid])))

    def test_excludes_claim_audit_trail(self):
        """宣称审计不进入世界指纹 —— 否则「宣称不可改写世界」的测试会自相矛盾。

        两个世界若有不同数量的宣称，它们的审计日志本来就该不同，
        但那不代表世界不同。
        """
        before = self.world.fingerprint()
        apply_claims(self.world, self.person,
                     [{"kind": "has_item", "item": "stone_axe", "text": "我有石斧"}])
        self.assertGreater(len(self.world.claims), 0)
        self.assertEqual(before, self.world.fingerprint())
        # 但完整指纹必须能看出这条记录
        self.assertNotEqual(self.world.fingerprint(), self.world.fingerprint_all())


# =====================================================================
# 5. 自由表达落盘必须限长
# =====================================================================

class FreeTextIsBounded(unittest.TestCase):
    """复核缺陷：一条 200000 字符的宣称被原样存进存档；目标文本 5004 字符进入 Goal。"""

    def setUp(self):
        self.world = _world(seed=41)
        self.person = self.world.living()[0]

    def test_claim_text_is_truncated(self):
        apply_claims(self.world, self.person,
                     [{"kind": "has_item", "item": "stone", "text": "x" * 200000}])
        self.assertLessEqual(len(self.world.claims[-1]["text"]), CLAIM_TEXT_LIMIT)

    def test_goal_text_is_truncated(self):
        sim = Simulation(self.world, {"default": ScriptedBrain(width=32)})
        sim.update_goal(self.person, Intent(text="t", goal_kind="g",
                                            goal_text="y" * 5000))
        self.assertIsNotNone(self.person.goal)
        self.assertLessEqual(len(self.person.goal.text), GOAL_TEXT_LIMIT)

    def test_non_dict_claims_are_ignored(self):
        apply_claims(self.world, self.person, ["不是字典", 42, None])
        self.assertEqual(len(self.world.claims), 0)


# =====================================================================
# 6. 邻居键不能在地图边缘回绕
# =====================================================================

class NeighbourKeysDoNotWrap(unittest.TestCase):
    """复核缺陷：x=0 时 x-1=-1，线性键回绕到上一行最后一列。

    `_approach` 曾把一个 9 格以外的地块当成目标的"左邻"。
    """

    def test_frontier_does_not_wrap(self):
        world = _world(seed=51, size=10, people=1)
        person = world.living()[0]
        brain = ScriptedBrain(width=10)
        view = build_view(world, person)
        tile = brain._frontier(view, 10, False, 1, 40)
        if tile is None:
            self.skipTest("这张地图没有边界地块可测")
        x, y = tile
        self.assertTrue(0 <= x < 10 and 0 <= y < 10, f"越界地块 {tile}")

    def test_approach_never_returns_negative_x(self):
        world = _world(seed=52, size=10, people=1)
        person = world.living()[0]
        brain = ScriptedBrain(width=10)
        view = build_view(world, person)
        # 找一处不可通行的已知地块（例如水域）作为目标
        target = None
        for key, tm in view.known_tiles.items():
            if not tm.explorable:
                target = (key % 10, key // 10)
                break
        if target is None:
            self.skipTest("这张地图视野内没有不可通行地块")
        dest = brain._approach(view, target)
        self.assertTrue(0 <= dest[0] < 10, f"_approach 返回越界坐标 {dest}")


# =====================================================================
# 7. 依赖表不能包含世界里根本拿不到的材料
# =====================================================================

class DesignMaterialsAreReachable(unittest.TestCase):
    """复核缺陷：MATERIAL_FORMS 里列了 hide / clay，但世界里拿不到。

    任何用到它们的新物品设计必然卡在「材料必须在手上」而被拒，等于不可达内容。
    """

    def test_every_design_material_exists_in_world(self):
        obtainable = set(ITEM_DEFS) | set(RESOURCE_KINDS)
        for mat in MATERIAL_FORMS:
            with self.subTest(material=mat):
                self.assertIn(mat, obtainable,
                              f"{mat} 在设计表里，但世界里没有任何途径获得它")

    def test_every_recipe_input_exists(self):
        obtainable = set(ITEM_DEFS) | set(RESOURCE_KINDS)
        for key, r in RECIPES.items():
            for kind in r.inputs:
                with self.subTest(recipe=key, input=kind):
                    self.assertIn(kind, obtainable)

    def test_unknown_material_is_rejected_cleanly(self):
        from wansheng.actions_craft import validate_design
        world = _world(seed=61)
        person = world.living()[0]
        verdict = validate_design(world, person, {
            "name": "皮甲", "parts": [{"material": "hide", "form": "sheet", "count": 1}],
            "joint": "binding", "use": "dig",
        })
        self.assertFalse(verdict.ok)
        self.assertIn("不认识", verdict.reason)

    def test_too_many_parts_returns_need_more(self):
        """文档 5.3：验证不了的复杂设计要"要求更多验证"，不能判成功。"""
        from wansheng.actions_craft import validate_design
        world = _world(seed=62)
        person = world.living()[0]
        verdict = validate_design(world, person, {
            "name": "复杂器械",
            "parts": [{"material": "wood", "form": "stick", "count": 1}] * 5,
            "joint": "binding", "use": "dig",
        })
        self.assertFalse(verdict.ok)
        self.assertEqual(verdict.code, "NEED_MORE")


# =====================================================================
# 8. 记忆顺序与「最近经历」
# =====================================================================

class RecentMemoriesAreActuallyRecent(unittest.TestCase):
    """复核缺陷：push_memory 压缩时按重要性排序，导致 memories[-6:] 不是最近的。"""

    def test_memories_stay_chronological_after_compaction(self):
        from wansheng.model import Person
        p = Person(pid=1, name="测", sex="男", birth_tick=0, age_years=20, pos=(0, 0))
        for i in range(400):
            p.push_memory(Memory(tick=i, kind="k", text=f"m{i}",
                                 importance=0.1 if i % 2 else 0.9))
        ticks = [m.tick for m in p.memories]
        self.assertEqual(ticks, sorted(ticks), "记忆列表必须保持按时间升序")
        self.assertLessEqual(len(p.memories), 200)

    def test_recent_memories_returns_newest(self):
        from wansheng.model import Person
        p = Person(pid=1, name="测", sex="男", birth_tick=0, age_years=20, pos=(0, 0))
        for i in range(400):
            p.push_memory(Memory(tick=i, kind="k", text=f"m{i}", importance=0.5))
        newest = p.recent_memories(3)
        self.assertEqual([m.tick for m in newest], [397, 398, 399])


# =====================================================================
# 9. 寻路预算与「不可达」的区分
# =====================================================================

class UnreachableIsNotMerelyExpensive(unittest.TestCase):
    """复核缺陷：A* 因 max_nodes 截断返回 None，会被当成"确定不可达"，

    进而写入 TileMemory.reachable=False 并随存档永久跟随人物。
    """

    def test_path_result_distinguishes_budget_from_unreachable(self):
        from wansheng.nav import find_path_ex
        world = _world(seed=71, size=32, people=1)
        t = world.terrain
        start = next((x, y) for y in range(32) for x in range(32) if t.passable(x, y))

        # 必须挑一个**真的与起点连通**的目标。地图上常见的坑是：
        # 随便取对角线上一个可通行格，它其实在另一块陆地上。
        # （第一版测试就是这么写错的：目标不可达，A* 的判断完全正确。）
        from collections import deque
        seen = {start}
        q = deque([start])
        while q:
            cx, cy = q.popleft()
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                n = (cx + dx, cy + dy)
                if n in seen or not t.passable(*n):
                    continue
                seen.add(n)
                q.append(n)
        goal = max(seen, key=lambda p: max(abs(p[0] - start[0]), abs(p[1] - start[1])))
        if max(abs(start[0] - goal[0]), abs(start[1] - goal[1])) < 5:
            self.skipTest("连通区域太小，测不出预算差异")

        tight = find_path_ex(t, start, goal, max_nodes=2)
        self.assertFalse(tight.found)
        self.assertFalse(tight.unreachable, "预算不足不应被当作不可达")

        normal = find_path_ex(t, start, goal)
        self.assertTrue(normal.found, "正常预算下必须能算出路径")

    def test_walled_off_goal_is_reported_unreachable(self):
        """真的被水围住的目标必须报告"确定不可达"，而不是超预算。

        注意必须围住**八邻**：寻路允许斜向移动，只堵正交四邻的话
        目标仍然可以从对角走进来（这也说明本寻路器不做"切角"限制）。
        """
        from wansheng.nav import find_path_ex
        world = _world(seed=72, size=32, people=1)
        t = world.terrain
        eight = [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)]
        for y in range(1, 31):
            for x in range(1, 31):
                if not all(t.passable(x + dx, y + dy) for dx, dy in eight + [(0, 0)]):
                    continue
                goal = (x, y)
                start = next(((sx, sy) for sy in range(32) for sx in range(32)
                              if t.passable(sx, sy)
                              and max(abs(sx - x), abs(sy - y)) > 3), None)
                if start is None:
                    continue
                for dx, dy in eight:
                    t.biome[y + dy, x + dx] = 0        # 0 = water
                self.assertFalse(t.passable(*goal) is False, "目标本身应仍可通行")
                self.assertFalse(t.passable(x + 1, y), "邻格应已被改成水")
                result = find_path_ex(t, start, goal)
                self.assertFalse(result.found, "被围住的目标不该被找到路径")
                self.assertTrue(result.unreachable, "被围住的目标应判定为确定不可达")
                return
        self.skipTest("这张地图找不到八邻全可通行、可以封闭的点")


# =====================================================================
# 10. 文档 5.3 的新物品创造路径必须真的能走通
# =====================================================================

class InventionPathIsReachable(unittest.TestCase):
    """回归：MakeDesign 曾经"存在但从未被执行"。

    行动注册表里有 make_design，但没有任何脑会提议它，SYSTEM_PROMPT 里也没有告诉
    模型有这条路 —— 于是文档 5.3「允许出现开发者未预先逐项设计的物品」在原型里
    等于没实现，而六条验收全都不会发现这件事。

    这条测试直接检查整条链路：脑能构造出设计 → 验证器放行 → 世界真的多出那个物品。
    """

    def test_scripted_brain_can_propose_a_design(self):
        from wansheng.ai import ScriptedBrain, build_view
        world = _world(seed=81, size=32, people=6)
        person = world.living()[0]
        # 给他凑齐条件：会打制与绑扎，手上有石头、木棍、纤维
        from wansheng.actions_basic import INVENTORY_LIMIT
        world.add_knowledge(person, "concept:sharp_edge", source="experiment")
        world.add_knowledge(person, "concept:binding", source="experiment")
        for kind, qty in (("stone", 3), ("wood", 3), ("fiber", 3)):
            world.spawn_item(kind, holder=person.pid, qty=qty)
        self.assertLess(len(person.inventory), INVENTORY_LIMIT)

        brain = ScriptedBrain(width=32)
        view = build_view(world, person)
        design = brain._pick_design(view)
        self.assertIsNotNone(design, "具备条件时应该能提出设计")
        self.assertIn("name", design)

    def test_design_can_actually_be_made(self):
        from wansheng.actions import start_action
        from wansheng.actions_craft import MakeDesign
        world = _world(seed=82, size=32, people=6)
        person = world.living()[0]
        world.add_knowledge(person, "concept:sharp_edge", source="experiment")
        world.add_knowledge(person, "concept:binding", source="experiment")
        for kind, qty in (("stone", 3), ("wood", 3), ("fiber", 3)):
            world.spawn_item(kind, holder=person.pid, qty=qty)
        person.fatigue = 0.0
        before = len(world.items)

        design = {
            "name": "绑柄石锤",
            "parts": [{"material": "stone", "form": "hammer", "count": 1},
                      {"material": "wood", "form": "stick", "count": 1}],
            "joint": "binding", "use": "strike",
        }
        ok, verdict = start_action(world, person, MakeDesign(design=design))
        self.assertTrue(ok, f"应当通过验证：{verdict.code} {verdict.reason}")

        # 结算（最多重试几次，制作本身有成功率）
        from wansheng.sim import Simulation
        sim = Simulation(world, {})
        for _ in range(20):
            if person.action is None:
                if any(it.kind == "designed" for it in world.items.values()):
                    break
                start_action(world, person, MakeDesign(design=design))
            sim.run(8 if person.action is None else person.action.remaining)

        designed = [it for it in world.items.values() if it.kind == "designed"]
        self.assertTrue(designed, "世界上应当出现这个新物品")
        item = designed[0]
        self.assertEqual(item.props.get("use"), "strike")
        self.assertGreater(len(world.items), before)


# =====================================================================
# 社会关系系统 V1：关系创建、更新、数值边界、信任度影响决策
# =====================================================================
from wansheng.model import Relationship  # noqa: E402


class SocialRelationshipsWork(unittest.TestCase):
    """社会关系系统：V1 核心行为验证。"""

    def _make_two_people_touching(self):
        cfg = WorldConfig(seed=42, width=24, height=24, people=2)
        world = create_world(cfg)
        p1 = world.living()[0]
        p2 = world.living()[1]
        # 把两个人放到相邻位置
        p1.pos = (10, 10)
        p2.pos = (10, 11)
        return world, p1, p2

    def test_talk_creates_relationship(self):
        """第一次交谈后，双方都应该建立关系记录。"""
        world, p1, p2 = self._make_two_people_touching()
        self.assertNotIn(p2.pid, p1.relationships)
        self.assertNotIn(p1.pid, p2.relationships)

        from wansheng.actions_social import Talk
        talk = Talk(target=p2.pid, text="你好")
        talk.check(world, p1)
        talk.complete(world, p1)

        self.assertIn(p2.pid, p1.relationships)
        self.assertIn(p1.pid, p2.relationships)
        self.assertGreater(p1.relationships[p2.pid].familiar, 0.0)

    def test_teach_success_increases_trust(self):
        """成功传授知识后，双方信任度都应该上升。"""
        world, p1, p2 = self._make_two_people_touching()
        # 先让两人认识
        from wansheng.actions_social import Talk, Teach
        talk = Talk(target=p2.pid, text="")
        talk.check(world, p1)
        talk.complete(world, p1)
        trust_before = p1.relationships[p2.pid].trust

        # p1 学会某个知识，然后教给 p2
        world.add_knowledge(p1, "concept:flint", source="experiment")
        teach = Teach(target=p2.pid, key="concept:flint")
        teach.check(world, p1)
        teach.complete(world, p1)

        trust_after = p1.relationships[p2.pid].trust
        self.assertGreater(trust_after, trust_before, "成功传授后信任度应该上升")

    def test_relationship_values_stay_in_range(self):
        """关系数值不能超出规定范围。"""
        world, p1, p2 = self._make_two_people_touching()
        from wansheng.actions_social import Talk
        # 连续交谈很多次
        for _ in range(50):
            talk = Talk(target=p2.pid, text="")
            talk.check(world, p1)
            talk.complete(world, p1)
            p1.pos = (10, 10)
            p2.pos = (10, 11)

        rel = p1.relationships[p2.pid]
        self.assertLessEqual(rel.familiar, 1.0)
        self.assertGreaterEqual(rel.familiar, 0.0)
        self.assertLessEqual(rel.trust, 1.0)
        self.assertGreaterEqual(rel.trust, 0.0)

    def test_relationship_saves_and_loads(self):
        """关系数据应该能正确存档和读档。"""
        world, p1, p2 = self._make_two_people_touching()
        from wansheng.actions_social import Talk
        talk = Talk(target=p2.pid, text="")
        talk.check(world, p1)
        talk.complete(world, p1)

        path = save_world(world, "runs/_test_rel.save.zip")
        restored = load_world(path)

        r1 = restored.people[p1.pid]
        self.assertIn(p2.pid, r1.relationships)
        self.assertGreater(r1.relationships[p2.pid].familiar, 0.0)

    def test_view_exposes_trust(self):
        """PersonView 应该暴露对其他人的信任度。"""
        world, p1, p2 = self._make_two_people_touching()
        from wansheng.actions_social import Talk
        talk = Talk(target=p2.pid, text="")
        talk.check(world, p1)
        talk.complete(world, p1)

        view = build_view(world, p1)
        trust_map = {pid: t for pid, t in view.trust_of_others}
        self.assertIn(p2.pid, trust_map)
        self.assertGreater(trust_map[p2.pid], 0.0)

    def test_system_prompt_tells_the_model_about_designs(self):
        from wansheng.ai import SYSTEM_PROMPT
        self.assertIn("make_design", SYSTEM_PROMPT,
                      "提示词必须告诉模型有 invent 这条路，否则它永远不会走")


# =====================================================================
# 11. 网页服务器必须能并发、不能死锁
# =====================================================================

class WebServerSurvivesConcurrency(unittest.TestCase):
    """回归：网页服务器曾因单线程 + 缺 Content-Length 而彻底卡死。

    故障现场：端口 8000 处于 Listen，但累积了 5 个 CloseWait 连接和 1 个
    Established 连接，curl 与浏览器全部超时（http_code=000）。
    成因是 `HTTPServer` 一次只处理一个连接，浏览器并发发起请求时后面的全部排队；
    只要有一个连接没被干净关闭，整个服务就再也不响应。

    这组测试在真实端口上启一个服务器进程，验证：
      - 并发多个请求全部成功（不是排队卡住）
      - POST /api/step 能推进世界
      - 响应带 Content-Length
      - 结束后不留 CloseWait 连接
    """

    PORT = 8399

    @classmethod
    def setUpClass(cls):
        import subprocess
        import time as _time
        py = sys.executable
        cls.proc = subprocess.Popen(
            [py, "-m", "wansheng.web_server", "--port", str(cls.PORT)],
            cwd=str(Path(__file__).resolve().parent.parent),
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )
        # 等端口就绪，最多 30 秒（建世界约 1~2 秒，首次请求会触发）
        cls.base = f"http://127.0.0.1:{cls.PORT}"
        import urllib.request
        for _ in range(60):
            try:
                with urllib.request.urlopen(cls.base + "/api/state", timeout=20) as r:
                    if r.status == 200:
                        return
            except Exception:                      # noqa: BLE001
                _time.sleep(0.5)
        cls.tearDownClass()
        raise unittest.SkipTest("网页服务器未能在 30 秒内就绪")

    @classmethod
    def tearDownClass(cls):
        proc = getattr(cls, "proc", None)
        if proc is not None and proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=10)
            except Exception:                      # noqa: BLE001
                proc.kill()

    def _get(self, path, timeout=60):
        import urllib.request
        with urllib.request.urlopen(self.base + path, timeout=timeout) as r:
            return r.status, r.read(), dict(r.headers)

    def _post(self, path, timeout=180):
        import urllib.request
        req = urllib.request.Request(self.base + path, data=b"", method="POST")
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read()

    def test_index_page_served(self):
        st, body, _ = self._get("/")
        self.assertEqual(st, 200)
        self.assertIn(b"<title>", body)

    def test_response_has_content_length(self):
        """缺 Content-Length 时客户端只能等连接关闭，这是卡死的成因之一。"""
        st, body, headers = self._get("/api/state")
        self.assertEqual(st, 200)
        self.assertIn("Content-Length", headers)
        self.assertEqual(int(headers["Content-Length"]), len(body))

    def test_state_has_all_fields(self):
        st, body, _ = self._get("/api/state")
        d = json.loads(body)
        for key in ("year", "season", "day", "population", "map_width",
                    "map_height", "biome", "shelter", "farm", "people",
                    "chronicle", "settlements", "tech_origins"):
            self.assertIn(key, d, f"状态缺少字段 {key}")
        n = d["map_width"] * d["map_height"]
        self.assertEqual(len(d["biome"]), n)
        self.assertEqual(len(d["shelter"]), n)
        self.assertEqual(len(d["farm"]), n)

    def test_concurrent_requests_all_succeed(self):
        """并发 10 个请求必须全部成功。单线程服务器这里会超时。"""
        import threading
        codes = []
        lock = threading.Lock()

        def worker():
            try:
                st, _, _ = self._get("/api/state", timeout=60)
            except Exception as exc:               # noqa: BLE001
                st = f"ERR {type(exc).__name__}"
            with lock:
                codes.append(st)

        threads = [threading.Thread(target=worker) for _ in range(10)]
        for t in threads:
            t.start()
        for t in threads:
            t.join(timeout=90)
        self.assertEqual(sorted(map(str, codes)), ["200"] * 10,
                         f"并发请求未全部成功：{codes}")

    def test_step_advances_the_world(self):
        _, body, _ = self._get("/api/state")
        day0 = json.loads(body)["day"]
        st, _ = self._post("/api/step")
        self.assertEqual(st, 200)
        _, body, _ = self._get("/api/state")
        day1 = json.loads(body)["day"]
        self.assertGreater(day1, day0, "POST /api/step 应当推进世界时间")

    def test_unknown_route_returns_404(self):
        import urllib.error
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            self._get("/api/nope")
        self.assertEqual(ctx.exception.code, 404)

    def test_no_close_wait_connection_leak(self):
        """结束后不应留下 CloseWait 连接（那是上一次死锁的现场特征）。"""
        for _ in range(5):
            self._get("/api/state")
        import subprocess
        try:
            out = subprocess.run(
                ["powershell", "-NoProfile", "-Command",
                 f"(Get-NetTCPConnection -LocalPort {self.PORT} -State CloseWait "
                 f"-ErrorAction SilentlyContinue | Measure-Object).Count"],
                capture_output=True, text=True, timeout=30,
            ).stdout.strip()
            self.assertEqual(out, "0", f"检测到 {out} 个 CloseWait 连接堆积")
        except FileNotFoundError:
            self.skipTest("powershell 不可用，跳过连接泄漏检查")


# =====================================================================
# 12. 死亡诊断：能解释"谁被什么杀死"
# =====================================================================

class DeathDiagnosisWorks(unittest.TestCase):
    """回归：死因必须能追溯，而不是一律兜底成"伤病"。

    背景：45 项测试全绿，但两个种子都在第 196 天全员死亡，死因显示"伤病"。
    这掩盖了真凶。诊断系统让 metabolize 对冷/饿/渴/疲劳分项累计伤害，
    死亡时按"累计伤害最大"的那一项定为直接死因，并记录终态与伤害构成。
    这条测试钉住两个事实：(1) 死因不再永远是"伤病"；(2) 死亡档案带诊断字段。
    """

    def _make_dying_of(self, source: str):
        """构造一个被指定因素杀死的人：把该因素的伤害拉满，其余清零。"""
        world = create_world(WorldConfig(seed=99, width=24, height=24, people=1))
        p = world.people[1]
        # 先清空各项，让 p 处于无伤状态
        p.hunger = 0.0
        p.thirst = 0.0
        p.fatigue = 0.0
        p.warmth = 70.0
        # health 设得极低，保证任何单类伤害都能一击致死；
        # fatigue 触发伤害只有 0.5，health 若设为 2.0 会打不死。
        p.health = 0.3
        if source == "cold":
            p.warmth = 0.0
        elif source == "hunger":
            p.hunger = 95.0
        elif source == "thirst":
            p.thirst = 95.0
        elif source == "fatigue":
            p.fatigue = 100.0
        return world, p

    def test_tick_registers_damage_by_source(self):
        world, p = self._make_dying_of("cold")
        sim = Simulation(world, {})
        sim.tick()
        self.assertTrue(p.dmg_history.get("cold", 0) > 0,
                        f"寒冷致死应该记录 cold 伤害，实际 {p.dmg_history}")

    def test_death_cause_traces_to_largest_damage(self):
        for source, expected in (("cold", "失温"), ("hunger", "饥饿"),
                                 ("thirst", "脱水"), ("fatigue", "力竭")):
            world, p = self._make_dying_of(source)
            sim = Simulation(world, {})
            sim.tick()
            self.assertEqual(p.death_cause, expected,
                             f"{source} 致死死因应为 {expected}，实际 {p.death_cause} "
                             f"伤害 {p.dmg_history}")

    def test_archive_has_diagnosis_fields(self):
        world, p = self._make_dying_of("thirst")
        sim = Simulation(world, {})
        sim.tick()
        arch = world.archive[-1]
        self.assertIn("dmg_history", arch)
        self.assertIn("final_state", arch)
        self.assertEqual(arch["cause"], "脱水")
        # 口渴在代谢里先涨再结算，所以终态接近 100 但不精确等于
        self.assertGreater(arch["final_state"]["thirst"], 90.0)

    def test_daily_resource_snapshot_recorded(self):
        world = create_world(WorldConfig(seed=99, width=24, height=24, people=4))
        sim = Simulation(world, {})
        sim.run_days(3)
        self.assertGreater(len(world.daily_resources), 0)
        first = world.daily_resources[0]
        for key in ("day", "season", "population", "berries_on_map",
                    "food_carried", "shelter_tiles", "house_tiles"):
            self.assertIn(key, first, f"每日资源快照缺少字段 {key}")


# =====================================================================
# 13. 玩家介入：LLM 脑驱动玩家角色 + 投胎连续性
# =====================================================================

class PlayerInterventionWorks(unittest.TestCase):
    """回归：玩家角色由独立脑（player）驱动，死后投胎仍保持 player。

    背景：LLMBrain / HttpChatAdapter / is_player / player_id 早已存在，
    但从未接成一个可玩的入口，且投胎逻辑有个 bug —— 只设 is_player + player_id，
    忘了把新玩家的 model_id 改成 "player"，导致转世的人退回脚本脑。
    """

    def test_mark_player_sets_flags_and_model(self):
        from wansheng.cli import mark_player
        world = _world()
        pid = mark_player(world, None)
        p = world.people[pid]
        self.assertTrue(p.is_player)
        self.assertEqual(p.model_id, "player")
        self.assertEqual(world.player_id, pid)

    def test_player_brain_uses_player_prompt(self):
        from wansheng.ai import PLAYER_SYSTEM_PROMPT, PlayerBrain, MockChatAdapter
        brain = PlayerBrain(MockChatAdapter())
        # 玩家脑应存在且能对视图做决策，不因缺真实模型而抛异常
        world = _world(seed=55, people=4)
        view = build_view(world, world.living()[0])
        intent = brain.decide(view)
        self.assertIsNotNone(intent, "mock 适配器应能产生一个意图")
        self.assertIn("你是这个世界的", PLAYER_SYSTEM_PROMPT)

    def test_mock_adapter_returns_parseable_json(self):
        from wansheng.ai import MockChatAdapter, PlayerBrain
        adapter = MockChatAdapter()
        world = _world(seed=56, people=4)
        view = build_view(world, world.living()[0])
        intent = PlayerBrain(adapter).decide(view)
        # mock 只产出 rest / observe 这两种无前提行动，必须是合法的
        self.assertIsNotNone(intent.action)
        self.assertIn(intent.action.NAME, ("rest", "observe"))
        self.assertGreater(adapter.calls, 0, "mock 适配器应被实际调用")

    def test_build_llm_adapter_falls_back_to_mock(self):
        from wansheng.ai import build_llm_adapter, MockChatAdapter
        adapter = build_llm_adapter({})  # 空环境 → mock
        self.assertIsInstance(adapter, MockChatAdapter)

    def test_build_llm_adapter_uses_http_when_configured(self):
        from wansheng.ai import build_llm_adapter, HttpChatAdapter
        adapter = build_llm_adapter({
            "WANSHENG_LLM_BASE_URL": "http://localhost:11434/v1",
            "WANSHENG_LLM_MODEL": "qwen2.5",
        })
        self.assertIsInstance(adapter, HttpChatAdapter)

    def test_player_sim_binds_player_brain(self):
        from wansheng.cli import mark_player, make_player_sim
        world = _world(seed=57, people=6)
        pid = mark_player(world, None)
        sim = make_player_sim(world, trace_pids={pid})
        # brain_for 应返回玩家脑而非脚本脑
        brain = sim.brain_for(world.people[pid])
        self.assertEqual(getattr(brain, "name", None), "player")

    def test_reincarnation_keeps_player_model(self):
        """投胎后新玩家的 model_id 必须是 player（这是修掉的 bug）。"""
        world = _world(seed=58, people=6)
        # 玩家死亡
        player = world.living()[0]
        player.is_player = True
        player.model_id = "player"
        world.player_id = player.pid
        player.alive = False
        player.health = 0.0

        # 找一位女性，让她和一位男性成为伴侣，并即将临产
        mother = next((p for p in world.living() if p.sex == "女"), None)
        if mother is None:
            self.skipTest("世界没有女性，无法构造临产")
        father = next((p for p in world.living()
                       if p.sex == "男" and p.pid != mother.pid), None)
        mother.partner_id = father.pid if father else None
        mother.pregnant_ticks = Simulation.PREGNANCY_TICKS - 1
        mother.birth_cooldown = 0

        sim = Simulation(world, {"default": ScriptedBrain(width=32),
                                 "player": _FakePlayerBrain()})
        sim.tick()  # 触发 _give_birth → newborns 非空 → 投胎分支

        new_player = world.people.get(world.player_id)
        self.assertIsNotNone(new_player, "投胎后 player_id 应指向一个新人物")
        if new_player.pid != player.pid:
            self.assertTrue(new_player.is_player)
            self.assertEqual(new_player.model_id, "player",
                             "投胎后的新玩家必须仍由玩家脑驱动，而不是退回脚本脑")


class _FakePlayerBrain:
    name = "player"

    def decide(self, view):
        from wansheng.ai import Intent
        return Intent(text="活下去", action=None)


if __name__ == "__main__":
    unittest.main(verbosity=2)
