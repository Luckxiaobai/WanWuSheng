# -*- coding: utf-8 -*-
"""寻路与空间查询。

只依赖地形，不依赖任何全局状态，因此既可以被 AI 用来「规划」，
也可以被行动验证器用来「复核」。两者共用同一套可达性判断，
避免出现「AI 认为能到、验证器认为不能到」的分歧。
"""
from __future__ import annotations

import heapq
from typing import Callable, Optional

from .world import Terrain

DIRS = [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)]
DIAG = 1.41421356


def step_cost(terrain: Terrain, x: int, y: int, dx: int, dy: int) -> float:
    base = terrain.move_cost(x + dx, y + dy)
    if base == float("inf"):
        return float("inf")
    return base * (DIAG if dx and dy else 1.0)


class PathResult:
    """寻路结果，区分「真的不可达」与「这次没算完」。

    这个区分很重要：MoveTo.on_rejected 会把 `unmet` 含 'reachable' 的目标写进
    `TileMemory.reachable=False`，而这个认知会随存档永久跟随人物。
    如果 A* 只是因为 max_nodes 截断而返回 None，就会把一个**实际可达**的地块
    永久标记为走不到。对抗性复核在 256×256 地图上复现了这条路径。
    """
    __slots__ = ("path", "exhausted")

    def __init__(self, path: Optional[list[tuple[int, int]]], exhausted: bool):
        self.path = path
        self.exhausted = exhausted

    @property
    def found(self) -> bool:
        return self.path is not None

    @property
    def unreachable(self) -> bool:
        """确定走不到（搜索已穷尽），而不是「这次没算完」。"""
        return self.path is None and self.exhausted


def find_path_ex(terrain: Terrain, start: tuple[int, int], goal: tuple[int, int],
                 max_nodes: int = 200000) -> PathResult:
    """带代价的 A*，区分「不可达」与「超预算」。

    max_nodes 从 20000 提到 200000：实测 256×256 地图上 (0,0)→(255,255)
    需要约 20001 次弹出才会被旧上限截断，而路径本身是存在的。
    """
    if start == goal:
        return PathResult([], True)
    if not terrain.passable(*goal) or not terrain.passable(*start):
        return PathResult(None, True)

    def h(x: int, y: int) -> float:
        return max(abs(x - goal[0]), abs(y - goal[1]))

    open_heap: list[tuple[float, tuple[int, int]]] = [(h(*start), start)]
    g: dict[tuple[int, int], float] = {start: 0.0}
    prev: dict[tuple[int, int], tuple[int, int]] = {}
    expanded = 0

    while open_heap:
        _, cur = heapq.heappop(open_heap)
        if cur == goal:
            path = [cur]
            while path[-1] in prev:
                path.append(prev[path[-1]])
            path.reverse()
            return PathResult(path[1:], True)
        expanded += 1
        if expanded > max_nodes:
            return PathResult(None, False)      # 超预算：不确定是否可达
        cx, cy = cur
        for dx, dy in DIRS:
            nx, ny = cx + dx, cy + dy
            if not terrain.passable(nx, ny):
                continue
            ng = g[cur] + step_cost(terrain, cx, cy, dx, dy)
            if ng < g.get((nx, ny), float("inf")):
                g[(nx, ny)] = ng
                prev[(nx, ny)] = cur
                heapq.heappush(open_heap, (ng + h(nx, ny), (nx, ny)))
    return PathResult(None, True)               # 搜索穷尽：确实不可达


def find_path(terrain: Terrain, start: tuple[int, int], goal: tuple[int, int],
              max_nodes: int = 200000) -> Optional[list[tuple[int, int]]]:
    """兼容旧签名。不可达或超预算都返回 None；需要区分请用 find_path_ex。"""
    return find_path_ex(terrain, start, goal, max_nodes).path


def bfs_nearest(terrain: Terrain,
                start: tuple[int, int],
                predicate: Callable[[int, int], bool],
                max_radius: int = 40) -> Optional[tuple[int, int]]:
    """广度优先找最近的满足条件的地块。用于「我该往哪走」这类决策。"""
    seen = {start}
    queue = [start]
    while queue:
        nxt: list[tuple[int, int]] = []
        for x, y in queue:
            if predicate(x, y):
                return (x, y)
            for dx, dy in DIRS:
                nx, ny = x + dx, y + dy
                if (nx, ny) in seen or not terrain.passable(nx, ny):
                    continue
                if max(abs(nx - start[0]), abs(ny - start[1])) > max_radius:
                    continue
                seen.add((nx, ny))
                nxt.append((nx, ny))
        queue = nxt
    return None


def nearest_known_tile(terrain: Terrain,
                       known_tiles: dict,
                       start: tuple[int, int],
                       predicate: Callable[[int, int, object], bool],
                       width: int,
                       max_search: int = 600) -> Optional[tuple[int, int]]:
    """在**人物自己已知的地块**里找目标，而不是在全局地图里找。

    这是文档 3.2 的关键约束：人物只能利用自己观察、探索、交流或推理所得的信息。
    AI 不能因为世界地图上某处有水，就直接走过去。
    """
    best: Optional[tuple[int, int]] = None
    best_d = 10 ** 9
    for key, tm in known_tiles.items():
        x, y = key % width, key // width
        if not predicate(x, y, tm):
            continue
        d = max(abs(x - start[0]), abs(y - start[1]))
        if d < best_d:
            best_d, best = d, (x, y)
        if max_search and len(known_tiles) > max_search and best_d <= 2:
            break
    return best