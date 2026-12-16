import { cellShape, drawMotif } from "./glass-joins.mjs";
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
const depths = ["#194866", "#5297a5", "#337994", "#22638a", "#22597a"];
const iconIds = new Map(allIcons().map((entry, i) => [entry.path, i]));
const sheets = {
  terrain: { cols: 10, width: 126, height: 144, count: 130 },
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
      const base = new PIXI.BaseTexture(image, { mipmap: PIXI.MIPMAP_MODES.OFF });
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

function paintChunk(grid, cells, strength, rough, typeOf) {
  const id = chunkId(cells[0].cell);
  const halo = new Map();
  const adjacent = cell => {
    const key = cell.join(",");
    const type = typeOf(key);
    if (chunkId(cell) !== id) halo.set(key, type);
    return type;
  };
  const art = new PIXI.Graphics();
  let ridges = null;
  const pending = [];
  const ground = new PIXI.Graphics();
  const facets = new PIXI.Graphics();
  const radius = grid.radius;
  for (const { cell, type, fill } of cells) {
    const shape = cellShape(grid, cell, type, adjacent, rough);
    const { center, sides, outline, artOutline, joins } = shape;
    const random = seededRandom("glass|" + cell.join(","));
    const tone = mixColor(fill, random() < 0.5 ? "#2d202b" : "#fff3ce", 0.03 + random() * 0.075);
    const rgb = parseInt(tone.slice(1), 16);
    ground.lineStyle(0.75, rgb).beginFill(rgb).drawPolygon(outline).endFill();
    const x = center.x + (random() - 0.5) * radius * 0.55;
    const y = center.y + (random() - 0.5) * radius * 0.58;
    if (strength > 0) {
      for (const side of sides) {
        const shade = random() < 0.5 ? 0xfff4bd : 0x261533;
        facets.beginFill(shade, 0.04 + random() * 0.19).drawPolygon([...side, x, y]).endFill();
      }
    }
    const row = rows.get(type);
    if (row === undefined) continue;
    if (type === "water" && seededRandom("wave|" + cell)() > 0.16) continue;
    const peak = type === "mountains" || type === "snow";
    if (peak) ridges ??= new PIXI.Graphics();
    pending.push({ center, outline: artOutline, joins, index: row * 10 + motifIndex(cell, type), peak, water: type === "water" });
  }
  facets.alpha = strength;
  return { ground, facets, art, ridges, halo, pending };
}

function dropChunk(chunk) {
  chunk.ground.destroy();
  chunk.facets.destroy();
  chunk.art.destroy();
  chunk.ridges?.destroy();
}

export class GlassTerrain {
  constructor() {
    this.base = new PIXI.Container();
    this.facets = new PIXI.Container();
    this.art = new PIXI.Container();
    this.ridges = new PIXI.Container();
    this.chunks = new Map();
    this.coast = null;
  }

  update(grid, zones, visible, colors, frames, world, drawCoast, joins = false) {
    const terrain = new Map();
    for (const z of zones) {
      for (const c of visible.get(z.id) ?? []) terrain.set(c.join(","), z.system.typeId);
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
      this.waterKey = waterKey;
    }
    const coastKey = JSON.stringify([world.coast, rough]) + waterKey;
    if (this.coastKey !== coastKey) {
      this.coast?.destroy({ children: true });
      this.coast = drawCoast(cells, near, typeOf, inside);
      this.coastKey = coastKey;
    }
    const groups = new Map();
    for (const cell of cells) {
      const id = chunkId(cell);
      if (!groups.has(id)) groups.set(id, []);
      const key = cell.join(",");
      const type = typeOf(key);
      const fill = type === "water" ? depths[this.depths.get(key)] ?? depths[0]
        : rows.has(type) ? palette[type] : paperColor(type, colors.get(type));
      groups.get(id).push({ cell, type, fill });
    }
    const strength = Math.min(1, Math.max(0, Number(world.glass ?? 74) / 100));
    for (const [id, chunk] of this.chunks) {
      if (groups.has(id)) continue;
      dropChunk(chunk);
      this.chunks.delete(id);
    }
    for (const [id, group] of groups) {
      const signature = JSON.stringify([layout, rough, strength > 0,
        group.map(c => [c.type, c.fill])]);
      let chunk = this.chunks.get(id);
      // A changed neighbour just outside the chunk can alter its last row of joins.
      if (chunk?.signature !== signature || [...chunk.halo].some(([key, t]) => typeOf(key) !== t)) {
        if (chunk) dropChunk(chunk);
        chunk = paintChunk(grid, group, strength, rough, typeOf);
        chunk.signature = signature;
        this.base.addChild(chunk.ground);
        this.facets.addChild(chunk.facets);
        this.art.addChild(chunk.art);
        if (chunk.ridges) this.ridges.addChild(chunk.ridges);
        this.chunks.set(id, chunk);
      }
      chunk.facets.alpha = strength;
      // Decoding either sheet must not invalidate ground, facets or depth data.
      if (chunk.pending && frames && joins !== null) {
        for (const tile of chunk.pending) {
          drawMotif(tile.peak ? chunk.ridges : chunk.art, tile, grid.radius, frames[tile.index], joins, tile.water);
        }
        chunk.pending = null;
      }
    }
    return [this.base, this.coast, this.facets, this.ridges, this.art];
  }

  detail(level) {
    this.art.visible = level >= 3;
    this.ridges.visible = level >= 2;
    this.facets.visible = level > 0;
    this.facets.alpha = [0, 0.3, 0.55, 0.8, 1, 1][level];
  }
}
