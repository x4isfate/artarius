import { cellKey } from "../data/world.mjs";

// A field spans contiguous terrain of the same kind, even across zone and chunk
// boundaries. Distances follow land, never jumping across a bay or another biome.
export function biomeFields(grid, cells, typeOf, pins) {
  const nodes = new Map();
  for (const cell of cells) {
    const key = cellKey(cell), type = typeOf(key);
    if (type !== "water") nodes.set(key, { cell, key, type, near: [], depth: -1, distance: -1 });
  }
  for (const node of nodes.values()) {
    for (const c of grid.neighbors(node.cell)) {
      const other = nodes.get(cellKey(c));
      if (other?.type === node.type) node.near.push(other);
    }
  }
  function flood(queue, field) {
    for (const n of queue) n[field] = 0;
    for (let i = 0; i < queue.length; i++) {
      const n = queue[i];
      for (const other of n.near) if (other[field] < 0) {
        other[field] = n[field] + 1;
        queue.push(other);
      }
    }
  }
  const result = new Map();
  for (const start of nodes.values()) {
    if (start.seen) continue;
    const region = [start], edge = [], chosen = [];
    let x = 0, y = 0;
    start.seen = true;
    for (const n of region) {
      n.point = grid.center(n.cell);
      x += n.point.x;
      y += n.point.y;
      if (n.near.length < 6) edge.push(n);
      if (pins.has(n.key)) chosen.push(n);
      for (const other of n.near) if (!other.seen) {
        other.seen = true;
        region.push(other);
      }
    }
    flood(edge, "depth");
    if (!chosen.length) {
      x /= region.length;
      y /= region.length;
      const offset = n => (n.point.x - x) ** 2 + (n.point.y - y) ** 2;
      chosen.push(region.reduce((a, b) => b.depth > a.depth ||
        (b.depth === a.depth && offset(b) < offset(a)) ? b : a));
    }
    flood(chosen, "distance");
    for (const n of region) {
      // Small, isolated cells retain their original silhouette.
      const focus = pins.has(n.key) || region.length >= 4;
      const weight = focus ? 1 / (1 + n.distance * 0.48) : 0;
      result.set(n.key, { weight, core: focus && !n.distance, neighbors: n.near.length });
    }
  }
  return result;
}
