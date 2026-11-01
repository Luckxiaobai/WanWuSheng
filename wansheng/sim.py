# -*- coding: utf-8 -*-
"""模拟引擎：时间推进、代谢、资源再生、行动推进、按需 AI 调度、死亡结算。

对应设计文档：
- 4.3 不要求所有人物每秒调用 AI：睡眠恢复、植物生长、普通移动由模拟系统推进；
  遇到新信息、冲突、危险、复杂计划或重要交流时，再按需调用模型。
- 5.1 行动闭环的第 5、6、7 步（执行、结算、反馈）在这里发生。
- 6.3 死亡后的记忆清理。
- 6.4 历史记录的成本控制。
- 8.2 混合模拟精度：阶段一只有单一精度；LOD 的挂载点已在 tick() 中标注。

时间单位：1 tick = 1 游戏小时。
"""
from __future__ import annotations

import numpy as np

from .actions import Action, Outcome, start_action
from .ai import AiScheduler, Brain, Intent, apply_claims, build_view
from .model import BODY_MAX, GOAL_TEXT_LIMIT, Goal, Person
from .world import TRAVEL_SIGHT, World, observe_surroundings

# ---- 代谢速率（每 tick = 1 小时）----
# 数值目标是：一个成年人从饱足到极饿约 4 天、到极渴约 2.5 天、清醒 26 小时后力竭。
# 文档开篇即声明「具体模型、数值……需要在原型阶段通过测试确定」，这些常数就是原型阶段的起点。
HUNGER_RATE = 1.00
THIRST_RATE = 1.70
FATIGUE_RATE = 3.80
YEAR_PER_TICK = 1.0 / (365.0 * 24.0)

# ---- 季节系统常量已移到 config.py，从这里再导出以便旧调用处不用改 ----
from .config import (  # noqa: E402
    DAYS_PER_YEAR, SEASON_LEN, SEASON_NAMES, season_index, season_name, year_of,
)

# ---- 体温系统（每 tick = 1 小时）----
# 这里的数值原来写成了「每天」的量级，却按「每 tick」施加，量纲错了 24 倍：
# 冬天 -1.5/tick × 24 = 每天 -36，而初始 warmth 只有 70，两天就归零；
# 归零后每 tick 扣 2.0 健康，100 健康只能撑 50 小时 ——
# 实测第 189 天（深冬）18 人同时冻死，所有种子都在第 189 天左右全灭。
#
# 现在按天定义，再除以 ticks_per_day 换算成每 tick：
#   冬天露天：每天 -36 度（约两天冻僵，但搭了棚子就能熬过去）
#   冬天有棚（shelter=1）：每天 -12
#   冬天有房（shelter=2）：每天 +12（生火取暖，能回升）
#   秋天：每天 -6 / 有遮蔽更好
#   夏天：每天 +7
#   春天：每天 +2（回暖）
WARMTH_PER_DAY = {
    3: (-36.0, -12.0, 12.0),   # 冬
    2: (-6.0, -2.0, 4.0),      # 秋
    1: (7.0, 7.0, 7.0),        # 夏
    0: (2.0, 2.0, 2.0),        # 春
}
WARMTH_FROZEN = 15.0   # 低于此值开始受伤
WARMTH_COLD = 30.0     # 低于此值轻微受伤

# 季节对资源生长的倍率（春最快，冬最慢）
SEASON_GROWTH_MULT = (1.7, 1.15, 0.62, 0.20)
# 季节对饥饿消耗的倍率（冬天消耗更快）
SEASON_HUNGER_MULT = (1.0, 1.0, 1.1, 1.3)
# 季节对口渴消耗的倍率（夏天更渴）
SEASON_THIRST_MULT = (1.0, 1.3, 1.0, 0.9)


# 人物 sex 的取值是 "女" / "男"（见 world.populate）。集中在这里判断，
# 避免各处散落字符串比较写错。曾经 sim.reproduce 里写成 `p.sex != "f"`，
# 而 "女" != "f" 恒为真，导致生育永远不会发生。
FEMALE = "女"


def is_female(person) -> bool:
    return person.sex == FEMALE


def is_male(person) -> bool:
    return person.sex == "男"

# ---- 资源再生速率（每 tick）。0 表示不可再生 ----
REGEN_RATE = {
    "water": 3.000,
    "berry": 0.140,
    "fiber": 0.120,
    "wood": 0.050,
    "game": 0.040,
    "stone": 0.000,   # 石料不可再生：文明越发展，好石料越稀缺
}

# 客观历史的保留策略（文档 6.4：区分重要事件与普通重复行为）
HISTORY_SOFT_LIMIT = 20000
KEEP_IMPORTANCE = 0.5


class Simulation:
    """世界推进器。它自己不改变世界状态，只调度行动与自然过程。"""

    def __init__(self, world: World,
                 brains: dict[str, Brain] | None = None,
                 scheduler: AiScheduler | None = None,
                 trace_pids: set[int] | None = None,
                 fallback: Brain | None = None):
        self.world = world
        self.brains = brains or {}
        # 文档 10.1：模型不可用时，可以等待、重试，或按玩家设置切换备用模型。
        self.fallback = fallback
        self.scheduler = scheduler or AiScheduler()
        self.trace_pids: set[int] = set(trace_pids or ())
        self.trace_log: list[dict] = []
        # AI 拿到的上一回合反馈（短程上下文，不进入存档，也不影响规则结算）
        self.last_results: dict[int, str] = {}
        self.model_failures = 0
        self.max_steps = 0

    # ---- 对外接口 ----
    def brain_for(self, person: Person) -> Brain | None:
        return self.brains.get(person.model_id) or self.brains.get("default")

    def _note_adulthood(self) -> None:
        """孩子16岁成年时记录（抄自参考实现）。"""
        w = self.world
        for p in w.living():
            if p.age_years >= 16 and not p.traits.get("adult_noted"):
                p.traits["adult_noted"] = True
                w.add_chronicle("grow", f"{p.name}十六岁了，开始自己决定要做什么", important=False)
                from .world import memory_of
                memory_of(w, p, "social", "我不再只是跟着大人走", importance=0.5)

    def _year_summary(self) -> None:
        """每年结束时记录年度总结（抄自参考实现）。"""
        w = self.world
        if w.day % 360 != 0 or w.day == 0:
            return
        year = int(w.day // 360)
        n = len(w.living())
        plant = len([p for p in w.living() if "plant" in p.knowledge])
        settle_names = "、".join(s["name"] for s in w.settlements) if w.settlements else "还没有稳定的聚落"
        w.add_chronicle("year", f"第 {year} 年结束。活着的人有 {n}。懂得种植的有 {plant} 人。{settle_names}", important=True)

    def tick(self) -> None:
        w = self.world
        w.tick += 1

        # 8.2 混合模拟精度：真实实现会在这里按区域选择精度。
        # 阶段一只有单一精度，保留挂载点以便阶段四接入批量结算。
        self.metabolize()
        self.settle_deaths()
        self.reproduce()
        self._parent_teach_kids()
        self._note_adulthood()
        self._detect_settlements()
        self._year_summary()
        self.regenerate()
        self.decay_items()
        self.advance_actions()
        self.poll_brains()

        if w.tick % w.cfg.ticks_per_day == 0:
            self._record_daily_resource()
            self.compact_history()

    def _record_daily_resource(self) -> None:
        """每天结束时记录一份资源快照（诊断用，回答"冬天到底缺不缺粮"）。

        只读、只追加，绝不影响任何规则结算。之所以要它：光是"最终死因"看不出
        资源何时开始恶化，把每天的库存、人口、住房列成曲线，才能判断是储备不足
        还是采集跟不上。
        """
        w = self.world
        t = w.terrain
        alive = w.living()
        food_held = sum(
            it.qty for p in alive for it in w.held_items(p)
            if it.definition.category == "food"
        )
        berries = float(t.resource["berry"].sum())
        shelter_tiles = int((t.shelter >= 1).sum())
        house_tiles = int((t.shelter >= 2).sum())
        w.daily_resources.append({
            "day": round(w.day, 1),
            "season": season_name(w.day),
            "population": len(alive),
            "berries_on_map": round(berries, 1),
            "food_carried": food_held,
            "shelter_tiles": shelter_tiles,
            "house_tiles": house_tiles,
        })

    def run(self, ticks: int) -> None:
        for _ in range(int(ticks)):
            self.tick()

    def run_days(self, days: float) -> None:
        self.run(round(days * self.world.cfg.ticks_per_day))

    # ---- 1. 自然与生命模拟（文档 10 章「自然与生命模拟器」）----
    def metabolize(self) -> None:
        # 季节影响代谢速率
        si = season_index(self.world.day)
        hunger_mult = SEASON_HUNGER_MULT[si]
        thirst_mult = SEASON_THIRST_MULT[si]

        for pid in sorted(self.world.people):
            p = self.world.people[pid]
            if not p.alive:
                continue
            resting = p.action is not None and p.action.action.NAME == "rest"

            p.hunger = min(BODY_MAX, p.hunger + HUNGER_RATE * hunger_mult)
            p.thirst = min(BODY_MAX, p.thirst + THIRST_RATE * thirst_mult)
            if not resting:
                p.fatigue = min(BODY_MAX, p.fatigue + FATIGUE_RATE)

            # 体温变化：按天定义的温度变化换算成每 tick。
            # shelter 是 0=露天 / 1=棚 / 2=房子，取值可能是 float，先取整再夹到 [0,2]。
            shelter = int(max(0, min(2, round(float(
                self.world.terrain.shelter[p.pos[1], p.pos[0]])))))
            per_day = WARMTH_PER_DAY[si][shelter]
            p.warmth = max(0.0, min(100.0, p.warmth + per_day / self.world.cfg.ticks_per_day))

            # ---- 分项伤害：每类伤害单独计算并记录，最后汇总 ----
            # 为什么拆开：之前把所有 dmg 加在一起、再用 if/elif 判断死因，
            # 导致「最后执行的 branch 被当成死因」，而多个因素共同致死时完全看不出
            # 谁才是主因。这里每类伤害独立计算，既算总伤害，也累计到诊断史里。
            dmg_cold = 0.0
            dmg_hunger = 0.0
            dmg_thirst = 0.0
            dmg_fatigue = 0.0

            if p.thirst > 88:
                dmg_thirst = 3.5
            elif p.thirst > 75:
                dmg_thirst = 1.2
            if p.hunger > 88:
                dmg_hunger = 2.2
            elif p.hunger > 75:
                dmg_hunger = 0.8
            if p.fatigue > 95:
                dmg_fatigue = 0.5
            if p.warmth < WARMTH_FROZEN:
                dmg_cold = 2.0      # 冻坏了
            elif p.warmth < WARMTH_COLD:
                dmg_cold = 0.6      # 有点冷

            dmg = dmg_cold + dmg_hunger + dmg_thirst + dmg_fatigue
            if dmg > 0:
                # 累计到诊断史（每种伤害只记实际造成的量）
                for src, val in (("cold", dmg_cold), ("hunger", dmg_hunger),
                                 ("thirst", dmg_thirst), ("fatigue", dmg_fatigue)):
                    if val > 0:
                        p.dmg_history[src] = p.dmg_history.get(src, 0.0) + val
                p.health = max(0.0, p.health - dmg)
            elif p.health > 0 and p.hunger < 45 and p.thirst < 45 and p.fatigue < 70:
                # health 恰好为 0 的人不再自然恢复，交由 settle_deaths 处理
                p.health = min(BODY_MAX, p.health + 0.35)

            p.age_years += YEAR_PER_TICK

    def _death_cause(self, p: Person) -> str:
        """死亡直接原因：不是看"哪个阈值先越过"，而是看"哪类伤害累计最多"。

        之前是 if/elif 依序判断 thirst/hunger/fatigue，最后兜底成"伤病"。
        这有个致命盲区：当冷+饿共同致死时，冷永远不会被识别，
        死因一律显示"伤病"，导致无法定位真凶。现在按累计伤害溯源。
        """
        keys = {
            "cold": "失温", "hunger": "饥饿", "thirst": "脱水",
            "fatigue": "力竭", "illness": "伤病",
        }
        # 优先看累计伤害最大的来源
        if p.dmg_history:
            worst = max(p.dmg_history, key=lambda k: p.dmg_history[k])
            if p.dmg_history[worst] > 0:
                return keys.get(worst, worst)
        # 没有伤害记录（例如出生即死、脚本直接置零）时退回阈值判断
        if p.thirst > 85:
            return "脱水"
        if p.hunger > 85:
            return "饥饿"
        if p.fatigue > 95:
            return "力竭"
        if p.warmth < WARMTH_FROZEN:
            return "失温"
        return "伤病"

    def settle_deaths(self) -> list[Person]:
        died = []
        for pid in sorted(self.world.people):
            p = self.world.people[pid]
            if not p.alive or p.health > 0:
                continue
            p.alive = False
            p.death_tick = self.world.tick
            p.death_cause = self._death_cause(p)
            p.action = None

            # 存入死者档案（抄自参考实现）
            self.world.archive.append({
                "pid": p.pid,
                "name": p.name,
                "sex": p.sex,
                "birth_tick": p.birth_tick,
                "death_tick": p.death_tick,
                "age_years": round(p.age_years, 1),
                "pos": p.pos,
                "cause": p.death_cause,
                # 死亡诊断：直接原因 + 分项累计伤害（谁扣血最多）
                "dmg_history": {k: round(v, 2) for k, v in sorted(p.dmg_history.items())},
                "final_state": {
                    "health": round(p.health, 1),
                    "warmth": round(p.warmth, 1),
                    "hunger": round(p.hunger, 1),
                    "thirst": round(p.thirst, 1),
                    "fatigue": round(p.fatigue, 1),
                },
                "mother_id": p.mother_id,
                "father_id": p.father_id,
                "partner_id": p.partner_id,
                "known_concepts": sorted(p.knowledge.keys()),
            })
            # 记入编年史
            self.world.add_chronicle("death", f"{p.name}死于{p.death_cause}，{round(p.age_years)}岁", important=True)

            # 伴侣关系解除
            if p.partner_id and p.partner_id in self.world.people:
                partner = self.world.people[p.partner_id]
                if partner.alive and partner.partner_id == p.pid:
                    partner.partner_id = None

            # 文档 6.3：先判断是否还有其他生命或遗物保存着关于他的信息，
            # 再决定个人记忆是否可以清除。
            cleaned = self.cleanup_memory(p)
            self.world.add_event(
                "death",
                f"{p.name} 死于{p.death_cause}，享年 {p.age_years:.1f} 岁"
                + ("，世上已无人记得他" if cleaned else ""),
                actors=[p.pid], pos=p.pos, importance=0.95)
            self.trace("结算", p.pid, f"死亡：{p.death_cause}")
            died.append(p)
        return died

    # ---- 生育系统 ----
    PREGNANCY_TICKS = 100 * 24      # 怀孕100天 = 2400 ticks
    BIRTH_COOLDOWN_TICKS = 220 * 24  # 产后冷却220天
    # 软性人口上限：超过这个数就不再生孩子，防止无限增长。
    # 注意：这里曾是 22，但初始人口是 40，且（修好生存后）前 160 天零死亡，
    # 于是 `len(living()) < 22` 恒为假，怀孕逻辑从不进入，出生恒为 0。
    # 现在改为按世界实际能养活的人口估算，且与初始人口脱钩。
    REPRODUCE_CAP = 80

    def reproduce(self) -> list[Person]:
        """推进怀孕、生产、新人口诞生。返回新出生的孩子列表。"""
        w = self.world
        newborns: list[Person] = []

        # 1. 推进怀孕天数
        for p in w.living():
            if p.pregnant_ticks is not None:
                p.pregnant_ticks += 1
                if p.pregnant_ticks >= self.PREGNANCY_TICKS:
                    baby = self._give_birth(p)
                    newborns.append(baby)

        # 2. 产后冷却倒计时
        for p in w.living():
            if p.birth_cooldown > 0:
                p.birth_cooldown -= 1

        # 3. 符合条件的伴侣有概率怀孕
        if len(w.living()) < self.REPRODUCE_CAP:  # 软性人口上限，防止无限增长
            for p in w.living():
                # 注意：sex 的取值是 "女"/"男"（见 world.populate），不是 "f"/"m"。
                # 这里曾经写成 p.sex != "f"，而 "女" != "f" 恒为真，
                # 于是所有女性都被跳过，生育永远不会发生 ——
                # 实测 400 天累计出生 0 人，人口只减不增。
                if not is_female(p) or p.pregnant_ticks is not None:
                    continue
                # 年龄18~46岁，不在冷却期，饥饿不严重
                if p.age_years < 18 or p.age_years > 46:
                    continue
                if p.birth_cooldown > 0 or p.hunger > 70:
                    continue
                # 必须有伴侣
                if p.partner_id is None:
                    continue
                partner = w.people.get(p.partner_id)
                if partner is None or not partner.alive:
                    continue
                if partner.age_years < 16 or partner.hunger > 78:
                    continue
                # 距离要近
                from .actions_basic import chebyshev
                if chebyshev(p.pos, partner.pos) > 2:
                    continue
                # 双方信任度要够高（>0.7，满分1.0）
                rel = p.relationships.get(partner.pid)
                if rel is None or rel.trust < 0.7:
                    continue

                # 怀孕概率：人口越少概率越高
                pop = len(w.living())
                chance = 0.02 if pop < 8 else 0.01 if pop < 14 else 0.004
                # 注意用 stream() 取命名子流，不能写 w.rng(...) ——
                # World.rng 是 Rng 对象，不是可调用函数。
                # 这里曾写成 w.rng("reproduce")，一进入就抛 TypeError，
                # 于是生育链路的每一步都是坏的。
                if w.rng.stream("reproduce").chance(chance):
                    p.pregnant_ticks = 0
                    w.add_event("birth", f"{p.name} 怀孕了，孩子的父亲是 {partner.name}",
                                actors=[p.pid, partner.pid], pos=p.pos, importance=0.7)

        # 玩家投胎：如果玩家死了，下一个出生的孩子就是新玩家
        player_alive = any(p.alive and p.is_player for p in self.world.people.values())
        if not player_alive and newborns:
            newborns[0].is_player = True
            newborns[0].model_id = "player"   # 关键：转世的人仍由玩家脑驱动，而不是退回脚本脑
            self.world.player_id = newborns[0].pid
            self.world.add_chronicle("player", f"你转世成了{newborns[0].name}", important=True)

        return newborns

    def _detect_settlements(self) -> None:
        """检测聚落：人聚集多了就形成村庄（抄自参考实现）。"""
        w = self.world
        # 每 180 天（两年）检查一次
        if w.day % 180 != 0:
            return
        # 找聚集的人
        living = [p for p in w.people.values() if p.alive]
        if len(living) < 3:
            return
        # 简单聚类：找中心
        for p in living:
            # 附近5格内有没有至少3个人
            nearby = [q for q in living
                      if abs(p.pos[0] - q.pos[0]) + abs(p.pos[1] - q.pos[1]) <= 5]
            if len(nearby) < 3:
                continue
            # 算中心
            cx = sum(q.pos[0] for q in nearby) // len(nearby)
            cy = sum(q.pos[1] for q in nearby) // len(nearby)
            # 离已有聚落超过7格才新建
            if any(abs(s["x"] - cx) + abs(s["y"] - cy) <= 7 for s in w.settlements):
                continue
            # 最年长的人当创始人
            founder = sorted(nearby, key=lambda x: -x.age_years)[0]
            # 地形特征命名
            base = "草甸"
            if w.terrain.in_bounds(cx, cy):
                biome = w.terrain.biome[cy, cx]
                if biome == 1:  # 水
                    base = "河湾"
                elif biome == 2:  # 森林
                    base = "林缘"
                elif biome == 3:  # 山
                    base = "石坡"
            name = f"{founder.name}{base}"
            # 重名处理
            taken = {s["name"] for s in w.settlements}
            if name in taken:
                name = f"上{name}"
            if name in taken:
                name = f"外{base}{len(w.settlements) + 1}"
            w.settlements.append({
                "id": f"s{len(w.settlements) + 1}",
                "name": name,
                "x": cx,
                "y": cy,
                "year": int(w.day // 360) + 1,
                "founder_id": founder.pid,
            })
            w.add_chronicle("settle", f"人们开始长期留在同一处，这里被叫做{name}", important=True)
            w.add_event("settle", f"人们开始长期留在同一处，这里被叫做{name}",
                        actors=[founder.pid], pos=(cx, cy), importance=0.8)
            from .world import memory_of
            memory_of(w, founder, "social", f"{name}是大家留下来的地方",
                      importance=0.8, tags={"settled": name})

    def _parent_teach_kids(self) -> None:
        """孩子从小跟着父母学知识（抄自参考实现）。"""
        w = self.world
        # 每 90 天（一季）学一次
        if w.tick % (90 * w.cfg.ticks_per_day) != 0:
            return
        for kid in w.living():
            # 6~16 岁的孩子才学
            if kid.age_years < 6 or kid.age_years >= 16:
                continue
            # 找父母
            parent = None
            if kid.mother_id and kid.mother_id in w.people:
                p = w.people[kid.mother_id]
                if p.alive:
                    parent = p
            if parent is None and kid.father_id and kid.father_id in w.people:
                p = w.people[kid.father_id]
                if p.alive:
                    parent = p
            if parent is None:
                continue
            # 从父母那里随机学一个他会但孩子不会的知识
            parent_knowledge = set(parent.knowledge.keys())
            kid_knowledge = set(kid.knowledge.keys())
            missing = parent_knowledge - kid_knowledge
            if not missing:
                continue
            key = sorted(missing)[0]
            w.add_knowledge(kid, key, source=f"from_parent:{parent.pid}")
            from .world import memory_of
            memory_of(w, kid, "social", f"{parent.name}教会了我{parent.knowledge[key].label}",
                      importance=0.6, tags={"learned": key})

    def _give_birth(self, mother: Person) -> Person:
        """生产：创建一个新的婴儿。"""
        from .model import Person
        from .world import observe_surroundings
        w = self.world
        father = w.people.get(mother.partner_id) if mother.partner_id else None

        # 创建婴儿
        pid = w.next_pid
        w.next_pid += 1
        baby = Person(
            pid=pid,
            name=f"{mother.name[0]}家的孩子",
            sex="女" if w.rng.stream("baby_sex").chance(0.5) else "男",
            birth_tick=w.tick,
            age_years=0.0,
            pos=mother.pos,
            hunger=10.0,
            thirst=10.0,
            fatigue=0.0,
            model_id="scripted",
            mother_id=mother.pid,
            father_id=father.pid if father else None,
        )
        # 婴儿天生就有基础认知
        from .model import INNATE_CONCEPTS
        for key in INNATE_CONCEPTS:
            w.add_knowledge(baby, key, source="innate")

        # 性格遗传：父母性格的平均加一点随机抖动（抄自参考实现）
        def _inherit_trait(key: str) -> float:
            mom_val = mother.traits.get(key, 0.5)
            dad_val = father.traits.get(key, 0.5) if father else 0.5
            base = (mom_val + dad_val) / 2.0
            jitter = w.rng.stream("baby_trait").uniform(-0.15, 0.15)
            return min(1.0, max(0.1, base + jitter))

        baby.traits["curious"] = _inherit_trait("curious")
        baby.traits["sociable"] = _inherit_trait("sociable")
        baby.traits["craft_skill"] = _inherit_trait("craft_skill")
        baby.traits["cautious"] = _inherit_trait("cautious")
        baby.traits["kindness"] = _inherit_trait("kindness")

        w.people[pid] = baby
        observe_surroundings(w, baby)

        mother.pregnant_ticks = None
        mother.birth_cooldown = self.BIRTH_COOLDOWN_TICKS

        # 父母与孩子自动建立关系
        from .actions_social import _update_relationship
        _update_relationship(w, mother, baby, familiar_delta=1.0, trust_delta=0.5)
        if father:
            _update_relationship(w, father, baby, familiar_delta=1.0, trust_delta=0.5)

        w.add_event("birth", f"{mother.name} 生下了孩子 {baby.name}",
                    actors=[baby.pid, mother.pid] + ([father.pid] if father else []),
                    pos=mother.pos, importance=0.85)
        return baby

    def cleanup_memory(self, person: Person) -> bool:
        """文档 6.3 死亡后的记忆清理。

        只有当没有其他生命记得他、也没有物品或记录保存相关信息时，
        个人记忆才清除。清除个人记忆不等于删除世界历史，也不等于让他的物品消失。
        """
        # 「有人记得他」不能靠姓名子串判断。姓名只有两个汉字，命中了
        # 「我在石原缝里找到一个果子」这种完全无关的记忆，就会让记忆清理永不触发。
        # 改为按结构化事实判断：记忆标签里记录了他，或者有人对他持有信念。
        remembered = any(
            m.tags.get("about") == person.pid or m.tags.get("from") == person.pid
            for other in self.world.living() for m in other.memories
        )
        has_belief = any(
            b.about_pid == person.pid or b.source_pid == person.pid
            for other in self.world.living() for b in other.beliefs.values()
        )
        # 有人把他的名字记进了社会认知，也算「记得」
        in_social = any(person.pid in other.social_map for other in self.world.living())
        # 他留下的物品是「世界遗留物」；文档 6.3 说这属于另一层，不阻止个人记忆清除，
        # 但会让「世上已无人记得他」这句话变得不准确，所以单独报告而不作为保留理由。
        has_relic = any(it.created_by == person.pid for it in self.world.items.values())
        # 注意：此处必须在写入死亡事件之前调用，否则事件本身会让条件恒为真。
        if remembered or has_belief or in_social:
            return False
        person.memories.clear()
        person.social_map.clear()
        person.beliefs.clear()
        return True

    # ---- 2. 资源再生与物品生命周期 ----
    def regenerate(self) -> None:
        t = self.world.terrain
        # 季节影响生长速度
        season_mult = SEASON_GROWTH_MULT[season_index(self.world.day)]
        for kind, rate in REGEN_RATE.items():
            if rate <= 0:
                continue
            cap = t.capacity.get(kind)
            cur = t.resource.get(kind)
            if cap is None or cur is None:
                continue
            mask = cap > 1e-6
            if not mask.any():
                continue
            growth = rate * season_mult * (1.0 - cur / np.maximum(cap, 1e-6))
            np.clip(growth, 0.0, None, out=growth)
            cur[mask] += growth[mask]
            np.minimum(cur, cap, out=cur)

        # 农田生长：春夏秋冬不同速度
        si = season_index(self.world.day)
        farm_growth_rate = (0.5, 0.3, 0.1, 0.0)  # 春最快，冬天不长
        growth_rate = farm_growth_rate[si]
        if growth_rate > 0:
            farm = self.world.terrain.farm
            mask = (farm > 0) & (farm < 100)
            if mask.any():
                farm[mask] = np.minimum(100, farm[mask] + growth_rate)
        # 冬天农田会冻死
        elif si == 3:
            farm = self.world.terrain.farm
            mask = farm > 0
            if mask.any():
                farm[mask] = np.maximum(0, farm[mask] - 0.5)

    def decay_items(self) -> None:
        w = self.world
        for iid in sorted(w.items):
            it = w.items[iid]
            d = it.definition
            if d.category == "fixture":
                it.durability -= 1.0
                if it.durability <= 0:
                    owner = w.people.get(it.created_by) if it.created_by else None
                    w.add_event("fixture_gone",
                                f"{owner.name if owner else '有人'}留下的{it.name}熄灭了",
                                pos=it.pos, importance=0.2)
                    w.remove_item(iid)
                continue
            if d.decay_per_day > 0:
                it.quality = max(0.0, it.quality - d.decay_per_day / (24.0 * 20.0))
                if it.quality <= 0.05:
                    w.remove_item(iid)

    # ---- 3. 行动推进（文档 5.1 第 5、6、7 步）----
    def advance_actions(self) -> None:
        w = self.world
        for pid in sorted(w.people):
            p = w.people[pid]
            st = p.action
            if not p.alive or st is None:
                continue

            st.remaining -= 1
            st.action.on_tick(w, p)

            if st.remaining <= 0:
                action = st.action
                p.action = None
                try:
                    outcome = action.complete(w, p)
                except Exception as exc:  # 规则层出错不能让世界停摆
                    outcome = Outcome(False, f"行动结算异常：{type(exc).__name__}")
                    self.model_failures += 1
                self.feedback(p, action, outcome)

    def feedback(self, person: Person, action: Action, outcome: Outcome) -> None:
        """文档 5.1 第 7 步：把真实结果交给人物，形成新记忆或修正原有认识。"""
        self.last_results[person.pid] = outcome.text
        if outcome.partial:
            self.world.stats["actions_partial"] += 1
        # 做完一件事，顺手看一眼身边 —— 人物的地理知识必须随行动而更新，
        # 否则他会一直按过时的记忆行动。
        observe_surroundings(self.world, person, radius=TRAVEL_SIGHT)
        self.trace("结算", person.pid, f"{action.describe()} → {outcome.text}")
        for line in outcome.log:
            self.trace("结算", person.pid, "　" + line)
        self.trace("反馈", person.pid, f"记忆更新：{outcome.text}")

    # ---- 4. AI 调度（文档 4.3、10.1）----
    def poll_brains(self) -> None:
        w = self.world
        for pid in sorted(w.people):
            p = w.people[pid]
            if not self.scheduler.due(w, p):
                continue
            brain = self.brain_for(p)
            if brain is None:
                continue

            view = build_view(w, p, self.last_results.get(p.pid))
            self.trace("观察", p.pid,
                       f"{p.name} 在第 {view.day} 天，位于 {view.pos}，"
                       f"饥饿 {view.hunger:.0f} 口渴 {view.thirst:.0f} 疲劳 {view.fatigue:.0f}，"
                       f"已知地块 {len(view.known_tiles)} 处")

            try:
                intent = brain.decide(view)
            except Exception as exc:
                # 文档 12 章风险表：模型服务或网络不可用时，基础模拟仍可运行。
                self.model_failures += 1
                w.add_event("ai_failure",
                            f"{p.name} 的模型调用失败（{type(exc).__name__}），世界继续运行",
                            actors=[p.pid], pos=p.pos, importance=0.3)
                self.trace("思考", p.pid, f"模型失败：{type(exc).__name__}，尝试备用模型")
                intent = None
                # 文档 10.1：模型不可用时，可以等待、重试，或按玩家设置切换备用模型。
                if self.fallback is not None and self.fallback is not brain:
                    try:
                        intent = self.fallback.decide(view)
                        w.add_event("ai_fallback",
                                    f"{p.name} 已切换到备用模型继续行动",
                                    actors=[p.pid], pos=p.pos, importance=0.2)
                        self.trace("思考", p.pid, "备用模型接管本回合决策")
                    except Exception:
                        intent = None
                if intent is None:
                    self.scheduler.note_result(w, p, None, False)
                    continue

            p.ai_calls += 1
            w.stats["ai_calls"] += 1

            if intent is None:
                self.scheduler.note_result(w, p, None, False)
                continue

            self.trace("思考", p.pid, intent.text or "（没有想法）")

            # 宣称只被核对、被记录，永远不产生世界状态变更。
            for line in apply_claims(w, p, intent.claims):
                self.trace("核对宣称", p.pid, line)

            started = False
            if intent.action is not None:
                self.trace("结构化", p.pid, intent.action.describe())
                started, verdict = start_action(w, p, intent.action)
                self.trace("验证", p.pid, f"{verdict.code}：{verdict.reason}")
                if started:
                    self.trace("执行", p.pid,
                               f"开始「{intent.action.describe()}」，预计 {p.action.total} 小时")
                else:
                    self.trace("执行", p.pid, "行动未发生，世界状态未改变")
                    # 文档 5.1 第 7 步同样适用于失败：把「为什么不行」变成人物的认识，
                    # 否则同一个人下一回合还会提出完全相同的无效行动。
                    try:
                        intent.action.on_rejected(w, p, verdict)
                    except Exception:
                        pass
            else:
                self.trace("结构化", p.pid, "（AI 没有提出可执行的行动）")

            self.update_goal(p, intent)
            self.scheduler.note_result(w, p, intent, started)

    def update_goal(self, person: Person, intent: Intent) -> None:
        """文档 4.4：人物可以改变或放弃目标，但应尽量能解释这种变化。

        原型做法：目标类型变化时建立新目标并保留失败痕迹；类型不变则只更新描述。
        """
        if not intent.goal_kind:
            return
        # 目标描述是 AI 的自由表达，会进入持久结构（文档 6.1 第 2 层）。
        # 因此必须限长——对抗性复核指出过一个 5004 字符的目标文本被原样写进存档。
        text = (intent.goal_text or intent.goal_kind)[:GOAL_TEXT_LIMIT]
        kind = intent.goal_kind[:64]
        g = person.goal
        if g is None or g.kind != kind:
            person.goal = Goal(kind=kind, text=text,
                               created_tick=self.world.tick, updated_tick=self.world.tick)
        else:
            g.text = text
            g.updated_tick = self.world.tick

    # ---- 5. 历史压缩（文档 6.4）----
    def compact_history(self) -> None:
        ev = self.world.events
        if len(ev) <= HISTORY_SOFT_LIMIT:
            return
        keep = [e for e in ev if e.importance >= KEEP_IMPORTANCE]
        keep.extend([e for e in ev if e.importance < KEEP_IMPORTANCE][-2000:])
        keep.sort(key=lambda e: e.tick)
        self.world.events = keep

    # ---- 6. 追踪 ----
    def trace(self, step: str, pid: int, text: str) -> None:
        if not self.trace_pids or pid not in self.trace_pids:
            return
        if len(self.trace_log) >= 20000:
            return
        self.trace_log.append({"tick": self.world.tick, "step": step, "pid": pid, "text": text})

    # ---- 7. 统计 ----
    def stats(self) -> dict:
        w = self.world
        alive = w.living()
        dead = w.dead()
        n = max(1, len(alive))
        knowledge_counts: dict[str, int] = {}
        for p in alive:
            for k in p.knowledge:
                knowledge_counts[k] = knowledge_counts.get(k, 0) + 1
        by_kind: dict[str, int] = {}
        for it in w.items.values():
            by_kind[it.kind] = by_kind.get(it.kind, 0) + it.qty
        return {
            "tick": w.tick,
            "day": round(w.day, 2),
            "population": len(alive),
            "deaths": len(dead),
            "avg_hunger": round(sum(p.hunger for p in alive) / n, 2),
            "avg_thirst": round(sum(p.thirst for p in alive) / n, 2),
            "avg_fatigue": round(sum(p.fatigue for p in alive) / n, 2),
            "avg_health": round(sum(p.health for p in alive) / n, 2),
            "items": len(w.items),
            "items_by_kind": dict(sorted(by_kind.items())),
            "events": len(w.events),
            "knowledge": dict(sorted(knowledge_counts.items())),
            "ai_calls": w.stats["ai_calls"],
            "ai_polls": self.scheduler.polls,
            "ai_skips": self.scheduler.skips,
            "actions_started": w.stats["actions_started"],
            "actions_rejected": w.stats["actions_rejected"],
            "claims_made": w.stats["claims_made"],
            "claims_unverified": w.stats["claims_rejected"],
            "model_failures": self.model_failures,
        }