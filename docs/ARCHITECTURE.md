# ARCHITECTURE.md — 万物生系统架构

> 本文档基于真实代码整理，记录模块职责、依赖关系和核心数据流。
> 修改代码前请先阅读本文档，确认改动范围。

---

## 一、整体分层

```
┌─────────────────────────────────────────┐
│  应用层（cli.py / observe.py）           │  命令行入口、输出渲染
├─────────────────────────────────────────┤
│  引擎层（sim.py）                        │  时间推进、调度、死亡
├─────────────────────────────────────────┤
│  系统层（actions/ai/persist/nav）        │  行动验证、AI决策、存档、寻路
├─────────────────────────────────────────┤
│  状态层（world.py / model.py）           │  世界状态、人物/物品/知识数据
├─────────────────────────────────────────┤
│  基础层（config.py / rng.py）            │  参数配置、确定性随机源
└─────────────────────────────────────────┘
```

**依赖方向：从上往下依赖，下层不依赖上层。**

---

## 二、模块职责与依赖

### 基础层

| 模块 | 职责 | 依赖 |
|------|------|------|
| `config.py` | 世界创建参数（WorldConfig）、5种环境类型定义 | 无 |
| `rng.py` | 确定性随机源，支持派生子流 | 无 |

### 状态层

| 模块 | 职责 | 依赖 |
|------|------|------|
| `model.py` | 数据模型：Person、Item、Goal、Knowledge、Memory、Recipe | config |
| `world.py` | 世界状态：地形生成、资源场、事件列表、状态指纹 | config, model, rng, numpy |

**关键约束：**
- `world.py` 是世界状态的唯一持有者
- `world.fingerprint()` 覆盖所有持久字段，用于确定性验证

### 系统层

| 模块 | 职责 | 依赖 |
|------|------|------|
| `actions.py` | Action 基类、注册表、统一验证器 | model, world |
| `actions_basic.py` | 基础行动：移动/观察/采集/吃/喝/休息/拾取/放下/等待 | actions, model, world |
| `actions_craft.py` | 制作行动：配方制造、试错发现、新物品设计 | actions, model, world |
| `actions_social.py` | 社交行动：交谈、传授 | actions, model, world |
| `nav.py` | 寻路、可达性计算 | world |
| `ai.py` | AI脑：ScriptedBrain、ClaimingBrain、LLMBrain、调度器 | model, world |
| `persist.py` | 存档读写（zip + JSON + npz） | world, model |

**关键约束：**
- 世界状态只能通过 `Action.complete()` 修改
- AI 只能看到 `PersonView`（只读视图），不能直接改世界

### 引擎层

| 模块 | 职责 | 依赖 |
|------|------|------|
| `sim.py` | 模拟引擎主循环：代谢、资源再生、行动推进、按需AI调度、死亡结算 | actions, ai, model, world, numpy |

**核心循环（每 tick = 1 游戏小时）：**
```
tick()
  ├─ metabolize()     饥饿/口渴/疲劳衰减
  ├─ settle_deaths()  死亡结算
  ├─ regenerate()     资源再生
  ├─ decay_items()     物品衰减
  ├─ advance_actions() 推进行动
  └─ ai_scheduler()   按需调用AI决策
```

### 应用层

| 模块 | 职责 | 依赖 |
|------|------|------|
| `observe.py` | 输出渲染：ASCII地图、统计、事件列表、trace | world, model |
| `cli.py` | 命令行入口：demo/run/selftest/trace/claims/persist/bench | 全部模块 |

---

## 三、核心数据修改路径

### 场景1：人物饿了，去采浆果

```
1. sim.py 代谢系统：person.hunger 增加
2. ai.py ScriptedBrain：判断饥饿值高 → 决定找食物
3. actions_basic.py Gather行动：
   - validate()：检查附近有没有浆果
   - complete()：world.tiles[位置].berry 减少，person.items 增加浆果
4. sim.py 反馈：person 记忆更新
```

**注意：** 所有世界状态修改都在 `Action.complete()` 里，AI 不能直接改。

### 场景2：人物学会打制石器

```
1. actions_craft.py Experiment行动：
   - validate()：检查有没有石料
   - complete()：随机发现新知识，写入 person.knowledge
   - 知识带来源：discovered_by
2. 以后 Craft 行动时，检查 person.knowledge 是否包含前置知识
```

**注意：** 知识不能凭空获得，必须通过 Experiment 或 Teach。

### 场景3：人物死亡

```
1. sim.py settle_deaths()：健康值<=0 → 标记死亡
2. 处理记忆：
   - 有人记得他 → 保留个人记忆
   - 没人记得他 → 清除个人记忆
3. 遗留物：掉在地上，变成世界物品
4. 客观历史：保留（死亡事件永久记录）
```

---

## 四、存档与读档机制

### 存档（persist.py）
- 格式：zip 包，内含 JSON（元数据）+ npz（数组数据）
- 内容：完整世界状态（地形、资源、人物、物品、事件、RNG状态）
- 指纹：存档时计算 world.fingerprint()，存在文件头
- **版本号：** 存档包含 `state_version` 字段（来自 `World.STATE_VERSION`）和 `package_version`（来自 `__version__`）

### 读档
- 验证文件完整性（指纹对比）
- **版本检查：** 读档时检查存档版本与当前世界状态版本是否匹配，不匹配则报错
- 恢复所有状态
- **确定性保证：** 读档续跑结果与不读档一直运行逐位一致
- **当前限制：** 版本不匹配时直接报错，不支持跨版本自动迁移

---

## 五、已存在的架构约束

1. **世界状态唯一写入口：Action.complete()**
   - 不能在 AI 脑里直接改 world.items 或 person.hunger

2. **知识必须有来源**
   - 每条 Knowledge 都有 source 字段（innate / discovered / taught）

3. **观察视图只读**
   - PersonView 是 frozen dataclass，不能修改

4. **确定性**
   - 所有随机数都走 Rng 类
   - 同种子重跑结果必须逐位一致

5. **宣称走只读旁路**
   - AI 说"我造好了石斧"只记录不生效

---

## 六、待评估的结构性问题（暂缓处理）

以下问题目前不影响运行，但随着项目规模增长可能需要重新评估。**现在不需要立即重构。**

| 问题 | 当前状态 | 什么时候再考虑 |
|------|----------|----------------|
| 没有事件总线 | 死亡处理直接调用记忆清理，现有规模下可以接受 | 未来死亡会影响人际关系、经济、声望等多个系统时 |
| ScriptedBrain 职责集中 | 726行，功能正常，决策规则都在一个类里 | 新增复杂决策规则、测试需求增加时 |
| LOD 分层 | 60人规模，性能完全够用 | 根据实际性能测试结果判断，不预设人口门槛 |

**已具备的能力（原误列为问题）：**
- 存档版本号：已实现 `state_version` 字段，读档时检查版本兼容性，不匹配则报错。当前不支持跨版本自动迁移。

---

## 七、修改代码时的检查清单

改之前先想清楚：
1. **要改哪个层？** 会不会影响下层？
2. **改的是数据还是逻辑？** 要不要同步改存档格式？
3. **有没有测试覆盖？** 改完跑 `run.bat test`
4. **会不会破坏确定性？** 有没有引入非确定性随机？
5. **要不要更新本文档？** 模块职责变了的话
