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
  terrain: { cols: 10, width: 126, height: 144 },
  marker: { cols: 15, width: 128, height: 128 },
  model: { cols: 15, width: 128, height: 128 },
  badge: { cols: 15, width: 80, height: 80 },
  icon: { cols: 15, width: 64, height: 64 }
};

export function markerFrame(path) {
  return iconIds.get(path);
}

// Three independent sets of motifs for the three colours of the HEXODDR grid.
// Changing a cell never changes its neighbours' choices.
export function motifIndex([i, j], type) {
  const group = ((j - Math.floor(i / 2) - i) % 3 + 3) % 3;
  const random = seededRandom(type + "|" + i + "|" + j);
  return [0, 4, 7][group] + Math.floor(random() * (group === 0 ? 4 : 3));
}

export function zoomLevel(width, previous) {
  const local = previous === 2 ? 60 : 64;
  const region = previous > 0 ? 24 : 28;
  return width >= local ? 2 : width >= region ? 1 : 0;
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
    image.src = new URL("../../assets/glass/" + name + ".png", import.meta.url).href;
    image.decode().then(() => {
      if (!this.refresh) return;
      const base = new PIXI.BaseTexture(image, { mipmap: PIXI.MIPMAP_MODES.OFF });
      const { cols, width, height } = sheets[name];
      const frames = Array.from({ length: name === "terrain" ? 130 : iconIds.size }, (_, i) => {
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

function paintChunk(grid, cells, strength) {
  const ground = new PIXI.Graphics();
  const facets = new PIXI.Graphics();
  const radius = grid.radius;
  for (const { cell, type, fill } of cells) {
    const center = grid.center(cell);
    const random = seededRandom("glass|" + cell.join(","));
    const vertices = grid.vertices(cell);
    const tone = mixColor(fill, random() < 0.5 ? "#2d202b" : "#fff3ce", 0.03 + random() * 0.075);
    const rgb = parseInt(tone.slice(1), 16);
    ground.lineStyle(0.75, rgb).beginFill(rgb).drawPolygon(vertices.flatMap(p => [p.x, p.y])).endFill();
    const x = center.x + (random() - 0.5) * radius * 0.55;
    const y = center.y + (random() - 0.5) * radius * 0.58;
    if (strength > 0) {
      for (const [i, a] of vertices.entries()) {
        const b = vertices[(i + 1) % vertices.length];
        const shade = random() < 0.5 ? 0xfff4bd : 0x261533;
        facets.beginFill(shade, 0.04 + random() * 0.19).drawPolygon([a.x, a.y, b.x, b.y, x, y]).endFill();
      }
    }
  }
  facets.alpha = strength;
  return { ground, facets };
}

function addMotifs(grid, cells, frames, art) {
  for (const { cell, type } of cells) {
    const row = rows.get(type);
    if (row === undefined) continue;
    if (type === "water" && seededRandom("wave|" + cell)() > 0.16) continue;
    const sprite = new PIXI.Sprite(frames[row * 10 + motifIndex(cell, type)]);
    sprite.anchor.set(0.5);
    const center = grid.center(cell);
    sprite.position.set(center.x, center.y);
    sprite.scale.set(grid.radius * 128 / (62 * 144));
    if (type === "water") sprite.alpha = 0.48;
    art.addChild(sprite);
  }
}

export class GlassTerrain {
  constructor() {
    this.base = new PIXI.Container();
    this.facets = new PIXI.Container();
    this.art = new PIXI.Container();
    this.chunks = new Map();
    this.coast = null;
  }

  update(grid, zones, visible, colors, frames, world, drawCoast) {
    const terrain = new Map();
    for (const z of zones) {
      for (const c of visible.get(z.id) ?? []) terrain.set(c.join(","), z.system.typeId);
    }
    const cells = grid.allCells();
    const typeOf = key => terrain.get(key) || "water";
    const near = c => grid.neighbors(c);
    const inside = c => grid.inBounds(c);
    const coastKey = JSON.stringify(world.coast) + "|" + cells.map(c => typeOf(c.join(",")) === "water" ? "0" : "1").join("");
    if (this.coastKey !== coastKey) {
      this.coast?.destroy({ children: true });
      this.coast = drawCoast(cells, near, typeOf, inside);
      this.depths = waterDistance(cells, near, typeOf, { inBounds: inside });
      this.coastKey = coastKey;
    }
    const groups = new Map();
    for (const cell of cells) {
      const id = Math.floor(cell[0] / 12) + "," + Math.floor(cell[1] / 12);
      if (!groups.has(id)) groups.set(id, []);
      const key = cell.join(",");
      const type = typeOf(key);
      const fill = type === "water" ? depths[this.depths.get(key)] ?? depths[0]
        : rows.has(type) ? palette[type] : paperColor(type, colors.get(type));
      groups.get(id).push({ cell, type, fill });
    }
    const strength = Math.min(1, Math.max(0, Number(world.glass ?? 74) / 100));
    for (const [id, group] of groups) {
      const signature = JSON.stringify([strength, group.map(c => [c.type, c.fill])]);
      const old = this.chunks.get(id);
      if (old?.signature !== signature) {
        if (old) {
          old.ground.destroy();
          old.facets.destroy();
          old.art.destroy({ children: true });
        }
        const { ground, facets } = paintChunk(grid, group, strength);
        const art = new PIXI.Container();
        this.base.addChild(ground);
        this.facets.addChild(facets);
        this.art.addChild(art);
        this.chunks.set(id, { signature, ground, facets, art, ready: false });
      }
      const chunk = this.chunks.get(id);
      if (frames && !chunk.ready) {
        addMotifs(grid, group, frames, chunk.art);
        chunk.ready = true;
      }
    }
    return [this.base, this.coast, this.facets, this.art];
  }

  detail(level) {
    this.art.visible = level > 0;
    this.facets.visible = level > 0;
  }
}
