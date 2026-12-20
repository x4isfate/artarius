import { cellShape, drawMotif } from "./glass-joins.mjs";
import { biomeFields } from "./biome-fields.mjs";
import { allIcons } from "../data/icons.mjs";
import { seededRandom } from "../geometry/geometry.mjs";
import { mixColor, paperColor, waterDistance } from "./atlas.mjs";

// Rows in terrain.png follow v12 art/ (jungle = tropics, mangrove = mangroves).
const palette = {
  plains: "#a2c367", forest: "#85a856", hills: "#bfae61", mountains: "#bd7f4a",
  swamp: "#67a983", desert: "#ecad5d", snow: "#b6cfd2", water: "#194866",
  savanna: "#dfa839", jungle: "#3b8161", taiga: "#538968", tundra: "#506b63", mangrove: "#37897d"
};
const rows = new Map(Object.keys(palette).map((id, i) => [id, i]));
const deep = "#194866";
const iconIds = new Map(allIcons().map((entry, i) => [entry.path, i]));
const sheets = {
  terrain: { cols: 10, width: 126, height: 144, count: 130 },
  hearts: { cols: 4, width: 126, height: 144, count: 12, ext: "svg" },
  joins: { cols: 4, width: 128, height: 128, count: 12, ext: "svg" },
  marker: { cols: 15, width: 128, height: 128 },
  model: { cols: 15, width: 128, height: 128 },
  badge: { cols: 15, width: 80, height: 80 },
  icon: { cols: 15, width: 64, height: 64 }
};

export function markerFrame(path) {
  return iconIds.get(path);
}

export function terrainRow(id) { return rows.get(id); }

// Three independent sets of motifs for the three colours of the HEXODDR grid.
// Changing a cell never changes its neighbours' choices.
export function motifIndex([i, j], type) {
  const group = ((j - Math.floor(i / 2) - i) % 3 + 3) % 3;
  const random = seededRandom(type + "|" + i + "|" + j);
  return [0, 4, 7][group] + Math.floor(random() * (group === 0 ? 4 : 3));
}

// Width on screen in px, independent of the scene's configured cell size.
// The lower threshold on zoom-out prevents flicker near a boundary.
const zoomSteps = [[14, 12], [28, 24], [46, 41], [72, 65], [116, 105]];
export function zoomLevel(width, previous = 0) {
  let level = 0;
  for (const [enter, leave] of zoomSteps) {
    if (width < (previous > level ? leave : enter)) break;
    level++;
  }
  return level;
}

// A layer owns the image resources. A late decode cannot touch a new scene.
export class GlassSheets {
  constructor(refresh) {
    this.refresh = refresh;
    this.pages = new Map();
  }

  get(name) {
    if (this.pages.has(name)) return this.pages.get(name);
    this.pages.set(name, null);
    const image = new Image();
    const { cols, width, height, count, ext = "png" } = sheets[name];
    image.src = new URL("../../assets/glass/" + name + "." + ext, import.meta.url).href;
    image.decode().then(() => {
      if (!this.refresh) return;
      const base = new PIXI.BaseTexture(image, { mipmap: name === "terrain" ? PIXI.MIPMAP_MODES.ON : PIXI.MIPMAP_MODES.OFF });
      const frames = Array.from({ length: count ?? iconIds.size }, (_, i) => {
        const x = (i % cols) * (width + 4) + 2;
        const y = Math.floor(i / cols) * (height + 4) + 2;
        return new PIXI.Texture(base, new PIXI.Rectangle(x, y, width, height));
      });
      this.pages.set(name, frames);
      this.refresh();
    }).catch(error => {
      if (!this.refresh) return;
      console.warn("Artarius | Using standard artwork for", name, error);
      this.pages.set(name, false);
      this.refresh();
    });
    return null;
  }

  destroy() {
    this.refresh = null;
    for (const frames of this.pages.values()) {
      if (!frames) continue;
      const base = frames[0].baseTexture;
      for (const frame of frames) frame.destroy(false);
      base.destroy();
    }
    this.pages.clear();
  }
}

function chunkId([i, j]) {
  return Math.floor(i / 12) + "," + Math.floor(j / 12);
}

// A single low-resolution depth texture shared by all shore chunks. Lighten
// selects the closest coast instead of summing light in narrow straits.
function depthWash(grid, cells, depths, previous) {
  if (!globalThis.document || !cells.length) return null;
  const step = grid.radius * Math.sqrt(3) / 5;
  let wash = previous;
  if (!wash) {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const c of cells) {
      const p = grid.center(c);
      left = Math.min(left, p.x);
      top = Math.min(top, p.y);
      right = Math.max(right, p.x);
      bottom = Math.max(bottom, p.y);
    }
    const surface = document.createElement("canvas");
    surface.width = Math.ceil((right - left) / step) + 10;
    surface.height = Math.ceil((bottom - top) / step) + 10;
    const x = left - 5 * step, y = top - 5 * step;
    wash = { x, y, surface, matrix: new PIXI.Matrix(step, 0, 0, step, x, y),
      texture: new PIXI.Texture(new PIXI.BaseTexture(surface, { mipmap: PIXI.MIPMAP_MODES.OFF })) };
  }
  const ctx = wash.surface.getContext("2d");
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = deep;
  ctx.fillRect(0, 0, wash.surface.width, wash.surface.height);
  ctx.globalCompositeOperation = "lighten";
  const brush = document.createElement("canvas");
  brush.width = brush.height = 36;
  const ink = brush.getContext("2d");
  const gradient = ink.createRadialGradient(18, 18, 2, 18, 18, 18);
  gradient.addColorStop(0, "#599da3");
  gradient.addColorStop(0.42, "#2c6c84");
  gradient.addColorStop(1, deep);
  ink.fillStyle = gradient;
  ink.fillRect(0, 0, 36, 36);
  for (const c of cells) {
    if (depths.get(c.join(",")) !== 0 || !grid.neighbors(c).some(n => depths.get(n.join(",")) === 1)) continue;
    const p = grid.center(c);
    ctx.drawImage(brush, (p.x - wash.x) / step - 18, (p.y - wash.y) / step - 18);
  }
  wash.texture.baseTexture.update();
  return wash;
}

function paintChunk(grid, cells, strength, rough, typeOf, legacy, wash) {
  const id = chunkId(cells[0].cell);
  const halo = new Map();
  const adjacent = cell => {
    const key = cell.join(",");
    const type = typeOf(key);
    if (chunkId(cell) !== id) halo.set(key, type);
    return type;
  };
  const art = new PIXI.Graphics();
  let waves = null;
  let ridges = null;
  const pending = [];
  const ground = new PIXI.Graphics();
  const facets = new PIXI.Graphics();
  const radius = grid.radius;
  for (const { cell, type, fill, field } of cells) {
    const shape = cellShape(grid, cell, type, adjacent, rough, legacy);
    const { center, sides, outline, artOutline, joins } = shape;
    const random = seededRandom("glass|" + cell.join(","));
    const water = type === "water";
    const weight = field?.weight ?? 0;
    const tone = weight ? mixColor(fill, "#ffe6ac", weight * 0.14) : fill;
    const rgb = parseInt(tone.slice(1), 16);
    if (water && wash && fill !== deep) {
      ground.lineStyle(0).beginTextureFill({ texture: wash.texture, matrix: wash.matrix }).drawPolygon(outline).endFill();
    } else ground.lineStyle(0.75, rgb).beginFill(rgb).drawPolygon(outline).endFill();
    const x = center.x + (random() - 0.5) * radius * 0.55;
    const y = center.y + (random() - 0.5) * radius * 0.58;
    if (!water && strength > 0) {
      for (const side of sides) {
        // A shared edge samples exactly the same broad light field on both
        // sides, so adjacent facets read as one pane across the grid.
        const u = (side[0] + side.at(-2)) / (2 * radius);
        const v = (side[1] + side.at(-1)) / (2 * radius);
        const light = Math.sin(u * 0.69 + v * 0.42) * 0.55 + Math.cos(v * 1.15 - u * 0.37) * 0.45;
        facets.beginFill(light > 0 ? 0xfff4bd : 0x261533, Math.abs(light) * 0.16).drawPolygon([...side, x, y]).endFill();
      }
    }
    const row = rows.get(type);
    if (row === undefined) continue;
    if (water && seededRandom("wave|" + cell)() > 0.045) continue;
    if (water) waves ??= new PIXI.Graphics();
    const peak = type === "mountains" || type === "snow";
    if (peak) ridges ??= new PIXI.Graphics();
    const scale = field?.core ? (field.neighbors ? 1.24 : 1.06)
      : !field?.neighbors ? 1 : 0.97 + Math.min(field.neighbors, 3) * 0.045 + weight * 0.29 + (random() - 0.5) * 0.27;
    const at = !field?.neighbors || field.core ? center : {
      x: center.x + radius * (random() - 0.5) * 0.23,
      y: center.y + radius * (random() - 0.5) * 0.3
    };
    const index = row * 10 + motifIndex(cell, type);
    // hearts.svg follows terrain.png order, skipping open water.
    const heart = field?.core ? (row < rows.get("water") ? row : row - 1) : null;
    pending.push({ center: at, outline: artOutline, joins, index, heart, peak, water, scale });
  }
  facets.alpha = strength;
  return { ground, facets, art, ridges, waves, halo, pending };
}

function dropChunk(chunk) {
  chunk.ground.destroy();
  chunk.facets.destroy();
  chunk.art.destroy();
  chunk.ridges?.destroy();
  chunk.waves?.destroy();
}

export class GlassTerrain {
  constructor() {
    this.base = new PIXI.Container();
    this.base.once?.("destroyed", () => this.wash?.texture.destroy(true));
    this.facets = new PIXI.Container();
    this.art = new PIXI.Container();
    this.ridges = new PIXI.Container();
    this.waves = new PIXI.Container();
    this.chunks = new Map();
    this.coast = null;
  }

  update(grid, zones, visible, colors, frames, world, drawCoast, joins = false, hearts = false) {
    const terrain = new Map();
    const pins = new Set(), overrides = new Map();
    for (const z of zones) {
      const points = new Set(z.system.geometry?.centers?.map(c => c.join(",")));
      for (const c of visible.get(z.id) ?? []) {
        const key = c.join(",");
        terrain.set(key, z.system.typeId);
        if (z.system.style?.terrainFill) overrides.set(key, z.system.style.color);
        if (points.has(key)) pins.add(key);
      }
    }
    const cells = grid.allCells();
    const typeOf = key => terrain.get(key) || "water";
    const near = c => grid.neighbors(c);
    const inside = c => grid.inBounds(c);
    const rough = !!world.rough;
    const origin = cells.length ? grid.center(cells[0]) : null;
    const layout = JSON.stringify([grid.radius, origin, cells[0], cells.at(-1), cells.length]);
    const waterKey = layout + "|" + cells.map(c => typeOf(c.join(",")) === "water" ? "0" : "1").join("");
    if (this.waterKey !== waterKey) {
      this.depths = waterDistance(cells, near, typeOf, { inBounds: inside });
      if (this.layout !== layout) {
        this.wash?.texture.destroy(true);
        this.wash = null;
        this.layout = layout;
      }
      this.wash = depthWash(grid, cells, this.depths, this.wash);
      this.waterKey = waterKey;
    }
    const coastKey = JSON.stringify([world.coast, rough]) + waterKey;
    if (this.coastKey !== coastKey) {
      this.coast?.destroy({ children: true });
      this.coast = drawCoast(cells, near, typeOf, inside);
      this.coastKey = coastKey;
    }
    const groups = new Map();
    const legacy = !!world.edgeMotifs;
    // Reuse across sheet decoding and changes to coast or lighting settings.
    const fieldKey = legacy ? null : layout + JSON.stringify([[...terrain], [...pins]]);
    if (this.fieldKey !== fieldKey) {
      this.fields = legacy ? null : biomeFields(grid, cells, typeOf, pins);
      this.fieldKey = fieldKey;
    }
    for (const cell of cells) {
      const id = chunkId(cell);
      if (!groups.has(id)) groups.set(id, []);
      const key = cell.join(",");
      const type = typeOf(key);
      const fill = type === "water" ? (this.depths.has(key) ? "#2c6c84" : deep)
        : rows.has(type) ? palette[type] : paperColor(type, colors.get(type));
      groups.get(id).push({ cell, type, fill: overrides.get(key) ?? fill, field: this.fields?.get(key) });
    }
    const strength = Math.min(1, Math.max(0, Number(world.glass ?? 74) / 100));
    for (const [id, chunk] of this.chunks) {
      if (groups.has(id)) continue;
      dropChunk(chunk);
      this.chunks.delete(id);
    }
    for (const [id, group] of groups) {
      const signature = JSON.stringify([layout, rough, legacy, strength > 0,
        group.map(c => [c.type, c.fill, c.field])]);
      let chunk = this.chunks.get(id);
      // A changed neighbour just outside the chunk can alter its last row of joins.
      if (chunk?.signature !== signature || [...chunk.halo].some(([key, t]) => typeOf(key) !== t)) {
        if (chunk) dropChunk(chunk);
        chunk = paintChunk(grid, group, strength, rough, typeOf, legacy, this.wash);
        chunk.signature = signature;
        this.base.addChild(chunk.ground);
        this.facets.addChild(chunk.facets);
        this.art.addChild(chunk.art);
        if (chunk.ridges) this.ridges.addChild(chunk.ridges);
        if (chunk.waves) this.waves.addChild(chunk.waves);
        this.chunks.set(id, chunk);
      }
      chunk.facets.alpha = strength;
      // Wait for the optional sheet only in chunks that actually need it.
      if (chunk.pending && frames && joins !== null && (hearts !== null || !chunk.pending.some(t => t.heart !== null))) {
        for (const tile of chunk.pending) {
          const texture = hearts?.[tile.heart] ?? frames[tile.index];
          drawMotif(tile.water ? chunk.waves : tile.peak ? chunk.ridges : chunk.art, tile, grid.radius, texture, joins, tile.water);
        }
        chunk.pending = null;
      }
    }
    return [this.base, this.coast, this.facets, this.ridges, this.art, this.waves];
  }

  detail(level) {
    this.art.visible = this.ridges.visible = true;
    this.art.alpha = [0.52, 0.68, 0.86, 1, 1, 1][level];
    this.ridges.alpha = [0.71, 0.84, 0.96, 1, 1, 1][level];
    this.waves.visible = level >= 3;
    this.facets.visible = level > 0;
    this.facets.alpha = [0, 0.3, 0.55, 0.8, 1, 1][level];
  }
}
