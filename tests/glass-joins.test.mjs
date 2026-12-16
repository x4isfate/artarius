import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import HexMath from "../scripts/hex/hexmath.mjs";
import { cellShape, clipFrame, edgeMotif, joinChance } from "../scripts/canvas/glass-joins.mjs";
import { GlassTerrain, motifIndex, zoomLevel } from "../scripts/canvas/glass.mjs";
import HexRenderer from "../scripts/canvas/hex-renderer.mjs";
import { roughPolygon } from "../scripts/geometry/geometry.mjs";

const regular = ["plains", "forest", "hills", "swamp", "desert", "savanna", "jungle", "taiga", "tundra", "mangrove"];
const peaks = ["mountains", "snow"];

test("12 distinct SVG joins, 100% ridges, 85% other land, no water or custom joins", () => {
  const svg = readFileSync(new URL("../assets/glass/joins.svg", import.meta.url), "utf8");
  const ids = [...svg.matchAll(/<g id="(\w+)"/g)].map(m => m[1]);
  assert.equal(ids.length, 12);
  for (const type of [...regular, ...peaks]) {
    const rate = peaks.includes(type) ? 1 : 0.85;
    assert.equal(joinChance(type), rate,
      `${type}: для гор и снегов оставляем 100%, для остальных сухопутных биомов 85%. В прототипе World-12 было 38%.`);
    let count = 0;
    for (let n = 0; n < 5000; n++) {
      const a = n + ",11", b = n + ",12";
      const m = edgeMotif(type, a, b);
      if (n < 20) assert.deepEqual(m, edgeMotif(type, b, a));
      if (m) {
        count++;
        assert.equal(ids[m.index], type);
      }
    }
    if (rate === 1) assert.equal(count, 5000);
    else assert.ok(Math.abs(count / 5000 - rate) < 0.025, type + " " + count);
  }
  for (const type of ["water", "custom"]) assert.equal(edgeMotif(type, "0,0", "1,0"), null);
});

test("lone mountain, shared ridge and uninterrupted interior edges", () => {
  const grid = new HexMath({ rows: 8, cols: 15 });
  for (const c of [[2, 11], [3, 11]]) {
    const lone = cellShape(grid, c, "mountains", () => "swamp", true);
    assert.deepEqual(lone.joins, []);
    assert.deepEqual(lone.outline, roughPolygon(grid.vertices(c), grid.radius * 0.3));
    for (let i = 0; i < lone.artOutline.length; i += 2) {
      const dx = Math.abs(lone.artOutline[i] - lone.center.x);
      const dy = Math.abs(lone.artOutline[i + 1] - lone.center.y);
      assert.ok(dx <= grid.radius * Math.sqrt(3) / 2 + 1e-8);
      assert.ok(dy + dx / Math.sqrt(3) <= grid.radius + 1e-8);
    }
    const same = cellShape(grid, c, "mountains", () => "mountains", true);
    assert.equal(same.joins.length, 6);
    assert.equal(same.outline.length, 12);
    for (const n of grid.neighbors(c)) {
      const pair = (a, b) => cellShape(grid, a, "mountains", p => String(p) === String(b) ? "mountains" : "snow", true);
      const left = pair(c, n), right = pair(n, c);
      assert.equal(left.joins.length, 1);
      assert.equal(right.joins.length, 1);
      const [a] = left.joins, [b] = right.joins;
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-8);
      assert.equal(a.width, b.width);
      assert.equal(a.flip, b.flip);
      assert.notEqual(motifIndex(c, "mountains"), motifIndex(n, "mountains"));
    }
  }
  const corner = cellShape(grid, [0, 0], "snow", () => "snow", true);
  assert.equal(corner.joins.length, 2);
  assert.equal(corner.outline.length, 12);
});

test("image clip keeps only the intersection of frame and cell", () => {
  const square = [0, 0, 10, 0, 10, 10, 0, 10];
  assert.deepEqual(clipFrame(square, 20, 20, 4, 4), []);
  const poly = clipFrame(square, 10, 5, 6, 6);
  assert.equal(poly.length, 8);
  assert.deepEqual(new Set(poly), new Set([7, 10, 2, 8]));
});

class Graphics {
  children = [];
  paths = [];
  textures = [];
  addChild(child) { this.children.push(child); child.parent = this; }
  destroy() {
    this.destroyed = true;
    if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1);
  }
  beginTextureFill({ texture }) { this.textures.push(texture); return this; }
  drawPolygon() { return this; }
  beginFill() { return this; }
  endFill() { return this; }
  lineStyle() { return this; }
  moveTo(x, y) { this.paths.push([x, y]); }
  lineTo(x, y) { this.paths.at(-1).push(x, y); }
}
globalThis.PIXI = { Graphics, Container: Graphics, Matrix: class {}, LINE_JOIN: {}, LINE_CAP: {} };

test("glass coast follows the actual land outline, even with double and hatch strokes", () => {
  const grid = new HexMath({ rows: 1, cols: 2 });
  const coast = pattern => HexRenderer.prototype._drawCoast.call({ grid, rough: true, glass: true },
    grid.allCells(), c => grid.neighbors(c), key => key === "0,0" ? "forest" : "water",
    c => grid.inBounds(c), { pattern }, grid.radius * 0.3);
  const land = cellShape(grid, [0, 0], "forest", () => "water", true);
  const line = land.sides.find(side => side.length > 4);
  assert.equal(line.length, 18);
  for (const pattern of ["", "rough", "double", "hatch"]) assert.deepEqual(coast(pattern).paths[0], line);
  assert.equal(coast("flat").paths[0].length, 4);
});

test("12x12 cache handles late sheets, joins across chunks, coast settings and zoom", () => {
  const terrain = new GlassTerrain();
  const grid = new HexMath({ rows: 3, cols: 36 });
  const visible = new Map([["mountains", [[1, 11], [1, 12]]], ["forest", []]]);
  const zones = [...visible.keys()].map(id => ({ id, system: { typeId: id } }));
  const frames = Array.from({ length: 130 }, () => ({ width: 126, height: 144 }));
  const joins = Array.from({ length: 12 }, () => ({ width: 128, height: 128 }));
  const update = (world = { rough: true }, tiles = frames, edges = joins) =>
    terrain.update(grid, zones, visible, new Map(), tiles, world, () => new Graphics(), edges);
  update({ rough: true }, null, null);
  const [west, middle, east] = terrain.chunks.values();
  const { depths, coast } = terrain;
  update({ rough: true }, frames, null);
  update();
  update({ rough: true, glass: 42 });
  assert.equal(west.facets.alpha, 0.42);
  for (const chunk of [west, middle]) assert.equal(chunk.ridges.textures.filter(t => t === joins[3]).length, 1);
  visible.set("mountains", [[1, 11]]);
  visible.set("forest", [[1, 12]]);
  update();
  assert.ok(west.art.destroyed && middle.art.destroyed);
  assert.equal(terrain.chunks.get("0,2"), east);
  assert.equal(terrain.art.children.length, 3);
  assert.equal(terrain.coast, coast);
  for (const chunk of terrain.chunks.values()) assert.ok(!chunk.ridges?.textures.includes(joins[3]));
  update({ rough: true, coast: { width: 2 } });
  assert.ok(coast.destroyed);
  assert.equal(terrain.chunks.get("0,2"), east);
  const second = terrain.coast;
  update({ rough: false, coast: { width: 2 } });
  assert.ok(second.destroyed && east.ground.destroyed);
  assert.equal(terrain.depths, depths);
  terrain.detail(0);
  assert.equal(terrain.art.visible, false);
  terrain.detail(2);
  assert.equal(terrain.ridges.visible, true);
  assert.equal(terrain.art.visible, false);
  terrain.detail(3);
  assert.equal(terrain.art.visible, true);
});

test("six zoom levels with hysteresis and direct jumps", () => {
  for (const [level, width] of [5, 14, 28, 46, 72, 116].entries()) {
    assert.equal(zoomLevel(width, 0), level);
    assert.equal(zoomLevel(width - 1, level), level);
  }
  assert.equal(zoomLevel(5, 5), 0);
  assert.equal(zoomLevel(120, 0), 5);
});
