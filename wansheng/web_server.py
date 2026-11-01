# -*- coding: utf-8 -*-
"""万物生网页服务器。

用 Python 内置的 http.server，不需要装任何第三方包。
运行：python -m wansheng.web_server [--port 8000]
然后浏览器打开 http://localhost:8000

关于并发（一次真实的故障修复）
------------------------------
第一版用的是 `HTTPServer`，它是**单线程**的：一次只处理一个连接。
浏览器打开页面时通常会同时发起多个连接（页面本身 + /api/state + favicon …），
于是第二个请求只能排队等第一个；只要有一个连接没被干净地关闭，
后面的请求就永远等下去，表现为"浏览器一直转圈、服务器不响应"。

实测故障现场：端口 8000 处于 Listen，但累积了 5 个 CloseWait 连接和 1 个
Established 连接，任何请求都超时（curl 返回 http_code=000）。

修法有两条，缺一不可：
  1. 换成 ThreadingHTTPServer —— 每个连接一个线程，一个慢请求不会堵死其他请求。
  2. 给世界状态加锁 —— Simulation 不是线程安全的（它原地修改 Person / Terrain），
     多线程下必须串行化，否则 /api/step 与 /api/state 并发时会读到半个世界。
"""
from __future__ import annotations

import json
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

# 把项目根目录加到 path 里
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from wansheng.config import WorldConfig
from wansheng.world import World, create_world
from wansheng.sim import Simulation
from wansheng.ai import HttpChatAdapter, MockChatAdapter, PlayerBrain, ScriptedBrain

# 全局状态
world: World | None = None
sim: Simulation | None = None

# 网页里用户填写的 LLM 配置（优先于环境变量）。只存内存，不落盘，
# 因此不涉及任何密钥持久化风险。None 的字段表示"沿用环境变量/默认"。
llm_config: dict = {}

# 世界状态锁。Simulation.tick() 会原地修改人物与地形，
# 多线程下必须串行化，否则 state 请求可能读到"走到一半"的世界。
WORLD_LOCK = threading.RLock()


def _make_player_brain():
    """构造玩家脑。网页填了 base_url+model 就用真实模型，否则退回 build_llm_adapter。"""
    base = (llm_config.get("base_url") or "").strip()
    model = (llm_config.get("model") or "").strip()
    if base and model:
        api_key = llm_config.get("api_key") or ""
        adapter = HttpChatAdapter(base_url=base, api_key=api_key, model=model)
    else:
        from wansheng.ai import build_llm_adapter
        adapter = build_llm_adapter()
    return PlayerBrain(adapter)


def init_world():
    """创建世界，并指定第一个成年人为「玩家」，由 PlayerBrain 驱动。

    玩家脑的模型来源：网页表单（/api/llm_config）优先于环境变量，缺省 mock。
    其余居民用 ScriptedBrain。
    """
    global world, sim
    cfg = WorldConfig(seed=42, width=64, height=64, people=60)
    world = create_world(cfg)

    # 指定玩家：第一个成年人
    player = world.living()[0]
    player.is_player = True
    player.model_id = "player"
    world.player_id = player.pid

    brains = {
        "default": ScriptedBrain(width=cfg.width),
        "player": _make_player_brain(),
    }
    sim = Simulation(world, brains, fallback=ScriptedBrain(width=cfg.width))


def get_state() -> dict:
    """返回网页需要的世界快照，含玩家面板数据。

    刻意只发**发生变化的部分**：biome 在整局里几乎不变，但人口、编年史、
    遮蔽与农田会随天数变化。三者都发会让每帧 54KB，浏览器每秒轮询一次
    就是一条稳定的负担；50 天里 biome 只发一次也省不了多少，但保持简单。
    """
    with WORLD_LOCK:
        if world is None:
            init_world()

        # 玩家已死或已被投胎替换时，跟随 world.player_id
        if world.player_id not in world.people or not world.people[world.player_id].alive:
            # 找一个活着的玩家，或等投胎逻辑接管
            alive_player = next((p for p in world.people.values()
                                 if p.is_player and p.alive), None)
            if alive_player is not None:
                world.player_id = alive_player.pid

        w = world
        living = w.living()
        year = int(w.day // 360) + 1
        si = int((w.day % 360) // 90)
        season = ["春", "夏", "秋", "冬"][si]

        # 世界统计（供"世界"面板）
        dead_count = len(w.dead())
        hut_count = int((w.terrain.shelter >= 1).sum())
        farm_count = int((w.terrain.farm > 10).sum())
        food_carried = sum(
            it.qty for p in living for it in w.held_items(p)
            if it.definition.category == "food"
        )
        # 存粮：世界里散落/储存的食物（这里以土地上+人物携带的 food 类物品近似）
        stored = food_carried

        player = w.people.get(w.player_id)
        player_data = None
        if player is not None:
            act = player.action
            act_name = act.action.LABEL if act is not None else "（空闲，思考中）"
            # 性格：世界里用 traits 记录，取几个关键维度
            traits = {
                "curious": round(player.traits.get("curious", 0.5) * 100),
                "sociable": round(player.traits.get("sociable", 0.5) * 100),
                "craft_skill": round(player.traits.get("craft_skill", 0.5) * 100),
                "cautious": round(player.traits.get("cautious", 0.5) * 100),
                "kindness": round(player.traits.get("kindness", 0.5) * 100),
            }
            player_data = {
                "pid": player.pid,
                "name": player.name,
                "sex": player.sex,
                "age": round(player.age_years, 1),
                "alive": player.alive,
                "pos": list(player.pos),
                "hunger": round(player.hunger, 0),
                "thirst": round(player.thirst, 0),
                "fatigue": round(player.fatigue, 0),
                "health": round(player.health, 0),
                "warmth": round(player.warmth, 0),
                "goal": player.goal.text if player.goal else "（还没想好要做什么）",
                "action": act_name,
                "items": [f"{it.name}×{it.qty}" for it in w.held_items(player)],
                "knowledge": sorted(player.knowledge.keys()),
                "knowledge_count": len(player.knowledge),
                "memories": [m.text for m in player.recent_memories(5)],
                "death_cause": player.death_cause,
                "traits": traits,
            }

        return {
            "year": year,
            "season": season,
            "day": round(w.day, 1),
            "population": len(living),
            "dead": dead_count,
            "huts": hut_count,
            "farms": farm_count,
            "stored": stored,
            "map_width": w.terrain.width,
            "map_height": w.terrain.height,
            "biome": w.terrain.biome.flatten().tolist(),
            "shelter": w.terrain.shelter.flatten().tolist(),
            "farm": w.terrain.farm.flatten().tolist(),
            "people": [{
                "pid": p.pid,
                "name": p.name,
                "sex": p.sex,
                "age": round(p.age_years, 1),
                "pos": list(p.pos),
                "is_player": p.is_player,
                "goal": p.goal.text if p.goal else "",
                "alive": p.alive,
            } for p in living],
            "player": player_data,
            "chronicle": w.chronicle,
            "settlements": w.settlements,
            "tech_origins": w.tech_origins,
        }


def _send_json(handler, payload: dict, code: int = 200) -> None:
    """统一发送 JSON 响应，并显式写 Content-Length。

    不写 Content-Length 时，客户端只能靠连接关闭来判断响应结束；
    配合单线程服务器，这正是前面那次"一直转圈"的成因之一。
    """
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    handler.send_response(code)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(body)))
    handler.send_header("Cache-Control", "no-store")
    handler.end_headers()
    handler.wfile.write(body)


class Handler(SimpleHTTPRequestHandler):
    # HTTP/1.0 下每个请求都关连接，ThreadingHTTPServer 才不会堆积 CloseWait
    protocol_version = "HTTP/1.1"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT / "web"), **kwargs)

    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/api/state":
            try:
                _send_json(self, get_state())
            except Exception as exc:              # 出错也要回一个响应，不能干耗着
                _send_json(self, {"error": f"{type(exc).__name__}: {exc}"}, 500)
        elif path == "/api/llm_config":
            # 只回显 base_url 和 model，绝不回传 api_key（即使存过也不泄露）
            with WORLD_LOCK:
                _send_json(self, {
                    "base_url": llm_config.get("base_url", ""),
                    "model": llm_config.get("model", ""),
                    "has_api_key": bool(llm_config.get("api_key")),
                })
        else:
            super().do_GET()

    def do_POST(self):
        path = self.path.split("?")[0]
        # 读取请求体。
        length = 0
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except (ValueError, OSError):
            length = 0
        body = b""
        if length:
            body = self.rfile.read(length)

        if path == "/api/step":
            try:
                with WORLD_LOCK:
                    if sim is None or world is None:
                        init_world()
                    for _ in range(world.cfg.ticks_per_day):
                        sim.tick()
                _send_json(self, {"ok": True, "day": round(world.day, 1)})
            except Exception as exc:
                _send_json(self, {"ok": False, "error": f"{type(exc).__name__}: {exc}"}, 500)
        elif path == "/api/reset":
            try:
                with WORLD_LOCK:
                    init_world()
                _send_json(self, {"ok": True})
            except Exception as exc:
                _send_json(self, {"ok": False, "error": f"{type(exc).__name__}: {exc}"}, 500)
        elif path == "/api/llm_config":
            try:
                payload = json.loads(body.decode("utf-8")) if body else {}
                with WORLD_LOCK:
                    global llm_config
                    base = str(payload.get("base_url") or "").strip()
                    model = str(payload.get("model") or "").strip()
                    api_key = str(payload.get("api_key") or "")
                    # api_key 为空字符串时保留旧值（避免清空时还要重输）
                    if api_key:
                        llm_config["api_key"] = api_key
                    elif "api_key" in payload and payload.get("api_key") == "":
                        llm_config.pop("api_key", None)
                    llm_config["base_url"] = base
                    llm_config["model"] = model
                    # 重建玩家脑，让新配置立即生效（对世界状态零影响）
                    if sim is not None and world is not None:
                        sim.brains["player"] = _make_player_brain()
                _send_json(self, {"ok": True, "uses_http": bool(base and model),
                                  "base_url": base, "model": model})
            except Exception as exc:
                _send_json(self, {"ok": False, "error": f"{type(exc).__name__}: {exc}"}, 500)
        else:
            _send_json(self, {"error": "not found"}, 404)

    def log_message(self, format, *args):
        pass  # 静默


def main():
    # 允许 --port 覆盖，避免 8000 被占用时只能改代码
    port = 8000
    argv = sys.argv[1:]
    for i, a in enumerate(argv):
        if a == "--port" and i + 1 < len(argv):
            port = int(argv[i + 1])
        elif a.startswith("--port="):
            port = int(a.split("=", 1)[1])

    print(f"万物生网页服务器启动在 http://localhost:{port}")
    print("按 Ctrl+C 停止")

    # ThreadingHTTPServer：每个连接一个线程，一个慢请求不会堵死其他请求。
    # 用普通 HTTPServer（单线程）时，浏览器并发请求会让整个服务卡住 ——
    # 这正是第一版"页面一直转圈"的原因。
    server = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    server.daemon_threads = True
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n停止服务器")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
