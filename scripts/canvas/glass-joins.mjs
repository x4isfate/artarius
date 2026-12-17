import { roughEdge, seededRandom } from "../geometry/geometry.mjs";

// Order of frames in assets/glass/joins.svg. Sizes are relative to the hex radius.
const motifs = new Map([
  ["plains", 0.53], ["forest", 0.58], ["hills", 1.02], ["mountains", 1.24],
  ["swamp", 0.72], ["desert", 0.92], ["snow", 1.24], ["savanna", 0.60],
  ["jungle", 0.61], ["taiga", 0.64], ["tundra", 0.69], ["mangrove", 0.72]
].map(([type, size], index) => [type, { size, index }]));

// World-12 used 38% for forests, jungle, taiga, hills and desert.
// Foundry uses 85% for those five plus swamp, mangrove, savanna, plains and tundra.
export function joinChance(type) {
  if (type === "mountains" || type === "snow") return 1;
  return motifs.has(type) ? 0.85 : 0;
}

// Both halves must have the same seed, including across chunk boundaries.
export function edgeMotif(type, a, b) {
  const motif = motifs.get(type);
  if (!motif) return null;
  const random = seededRandom("join|" + type + "|" + (a < b ? a + "|" + b : b + "|" + a));
  if (random() >= joinChance(type)) return null;
  const width = motif.size * (0.84 + 0.24 * random());
  const height = width * (0.79 + 0.34 * random());
  const offset = (random() - 0.5) * (width > 0.9 ? 0.12 : 0.31);
  return { index: motif.index, width, height, offset, flip: random() < 0.5 };
}

// Reflect the center through each side to find the opposite cell, regardless
// of vertex order. The outline, glass facets and artwork share the same points.
export function cellShape(grid, cell, type, neighborType, rough, legacy = true) {
  const vertices = grid.vertices(cell);
  const center = grid.center(cell);
  const sides = [], outline = [], artOutline = [], joins = [];
  for (const [i, a] of vertices.entries()) {
    const b = vertices[(i + 1) % vertices.length];
    const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
    const other = grid.cellAt({ x: 2 * x - center.x, y: 2 * y - center.y });
    const adjacent = grid.inBounds(other) ? neighborType(other) : null;
    const side = [a.x, a.y];
    artOutline.push(a.x, a.y);
    if (adjacent === type && !legacy) {
      // Extend the *existing* silhouette only into the safe interior of a
      // matching neighbour. The endpoints stay put at three-biome corners.
      if (type !== "water") for (const t of [0.24, 0.76]) {
        artOutline.push(a.x + t * (b.x - a.x) + 0.38 * (x - center.x),
          a.y + t * (b.y - a.y) + 0.38 * (y - center.y));
      }
    } else if (adjacent === type) {
      const key = cell.join(","), next = other.join(",");
      const motif = edgeMotif(type, key, next);
      if (motif) {
        // Jitter along the edge, with the same direction on both sides.
        const d = (key < next ? 1 : -1) * motif.offset / Math.sqrt(3);
        joins.push({ x: x + (y - center.y) * 2 * d, y: y - (x - center.x) * 2 * d, ...motif });
      }
    } else if (rough && adjacent) {
      // Colour may extend across the grid. Keep artwork inside both the
      // painted area and the original hex, even for an isolated peak.
      const nx = x - center.x, ny = y - center.y;
      const length2 = nx * nx + ny * ny;
      for (const [px, py] of roughEdge(a, b, grid.radius * 0.3)) {
        side.push(px, py);
        const overshoot = Math.max(0, ((px - x) * nx + (py - y) * ny) / length2);
        artOutline.push(px - nx * overshoot, py - ny * overshoot);
      }
    }
    outline.push(...side);
    sides.push([...side, b.x, b.y]);
  }
  return { center, sides, outline, artOutline, joins };
}

// Sutherland–Hodgman against one side of the image rectangle.
function cut(points, axis, bound, sign) {
  const result = [];
  let prev = points.length - 2;
  for (let i = 0; i < points.length; i += 2) {
    const a = points[prev + axis] - bound, b = points[i + axis] - bound;
    if (a * b < 0) {
      const t = a / (a - b);
      result.push(points[prev] + t * (points[i] - points[prev]),
        points[prev + 1] + t * (points[i + 1] - points[prev + 1]));
    }
    if (b * sign >= 0) result.push(points[i], points[i + 1]);
    prev = i;
  }
  return result;
}

export function clipFrame(points, x, y, w, h) {
  let poly = cut(points, 0, x - w / 2, 1);
  poly = cut(poly, 0, x + w / 2, -1);
  poly = cut(poly, 1, y - h / 2, 1);
  return cut(poly, 1, y + h / 2, -1);
}

// A single textured Graphics per chunk, no per-cell masks or per-edge sprites.
function stamp(art, outline, texture, x, y, w, h, flip, alpha = 1) {
  const sx = (flip ? -w : w) / texture.width, sy = h / texture.height;
  const matrix = new PIXI.Matrix(sx, 0, 0, sy, x - sx * texture.width / 2, y - h / 2);
  // Stay a fraction of a texel inside the frame to avoid wrapping into the next tile.
  const poly = clipFrame(outline, x, y, w - Math.abs(sx), h - sy);
  if (poly.length >= 6) art.beginTextureFill({ texture, matrix, alpha }).drawPolygon(poly).endFill();
}

export function drawMotif(art, shape, radius, tile, joins, water) {
  const { center, outline } = shape;
  const drawJoin = m => stamp(art, outline, joins[m.index], m.x, m.y,
    radius * m.width, radius * m.height, m.flip);
  if (joins) for (const m of shape.joins) if (m.y < center.y) drawJoin(m);
  const h = radius * 128 / 62 * (shape.scale ?? 1);
  stamp(art, outline, tile, center.x, center.y, h * 126 / 144, h, false, water ? 0.48 : 1);
  if (joins) for (const m of shape.joins) if (m.y >= center.y) drawJoin(m);
}
