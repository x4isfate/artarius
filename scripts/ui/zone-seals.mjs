import { esc } from "./dom.mjs";
import { layerIdOf } from "../data/world.mjs";
import { isShown } from "../data/view.mjs";
import { ZONE_TYPES } from "../data/zone-library.mjs";

// The ten engraved symbols of the gallery, plus maps for the other layers.
const paths = new Map(Object.entries({
  "politics": "M3 7 7 11 12 4 17 11 21 7 19 17H5ZM6 20H18",
  "regions": "M4 20H20M6 20V10H4V5H7V7H10V5H14V7H17V5H20V10H18V20M10 19V15Q12 11 14 15V19",
  "cultures": "M12 3 19 9 12 21 5 9ZM12 3V21M6 10H18M1 7 3 12M23 7 21 12",
  "religions": "M12 2 15 9 22 12 15 15 12 22 9 15 2 12 9 9ZM4 4 7 7M17 7 20 4M4 20 7 17M17 17 20 20",
  "art-lore": "M2 7Q5 3 9 7T16 7T22 7M2 12Q5 8 9 12T16 12T22 12M2 17Q5 13 9 17T16 17T22 17",
  "art-climate": "M12 6A6 6 0 1 1 11.99 6ZM12 1V3M12 21V23M1 12H3M21 12H23M4 4 6 6M18 18 20 20M4 20 6 18M18 6 20 4",
  "art-magic": "M3 9 8 4H16L21 9 12 21ZM3 9H21M9 9 12 4 15 9 12 21Z",
  "art-trade": "M2 9H22M3 6V14M21 6V14M5 14Q12 4 19 14M2 18Q5 15 9 18T16 18T22 18",
  "art-influence": "M12 2 20 6V12Q19 18 12 22Q5 18 4 12V6ZM12 6V18M8 10H16",
  "art-special": "M2 12Q12 -1 22 12Q12 25 2 12ZM12 9A3 3 0 1 1 11.99 9ZM12 2V4M12 20V22",
  "art-war": "M3 3L8 5 19 18M21 3L16 5 5 18M2 15L9 22M15 22L22 15M3 21L6 18M18 18L21 21",
  "art-deposits": "M2 18L9 6 13 12 16 8 22 18ZM9 6L10 18M13 12L16 18",
  phenomena: "M14 2L4 14H11L9 22 20 9H13Z",
  overlay: "M12 2L22 8 12 14 2 8ZM2 13L12 19 22 13M2 17L12 23 22 17"
}));
const originals = new Map(ZONE_TYPES.map(t => [t.id, t.layerId]));
const aliases = new Map([["народ", "cultures"], ["вера", "religions"], ["держава", "politics"],
  ["провинция", "regions"], ["область", "regions"], ["культура", "art-lore"], ["торговля", "art-trade"],
  ["влияние", "art-influence"], ["магия", "art-magic"], ["климат", "art-climate"]]);

export function zoneGlyph(type, layer) {
  const key = originals.get(type?.id) ?? aliases.get(type?.name?.trim().toLowerCase()) ?? layer;
  return paths.get(key) ?? paths.get("overlay");
}

export function zoneSeal(type, color, layer, size = "") {
  const path = zoneGlyph(type, layer);
  const tint = /^#[0-9a-f]{6}$/i.test(color) ? color : "#dcae77";
  return `<svg class="art-zone-seal${size}" viewBox="0 0 32 36" aria-hidden="true">
    <path d="M16 1.5 30.5 10V26L16 34.5 1.5 26V10Z" fill="#21131d" stroke="${tint}" stroke-width="2.5"/>
    <path d="M16 3 29 10.7 16 18 3 10.7Z" fill="${tint}" opacity=".28"/>
    <path d="M3 10.7 16 18V33L3 25Z" fill="#fff0c7" opacity=".08"/>
    <path d="M16 3 29 10.7V25L16 33 3 25V10.7Z" fill="none" stroke="#ffe0a2" stroke-width=".7"/>
    <path d="${path}" transform="translate(5.2 7.2) scale(.9)" fill="none" stroke="#fff1cd" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2"/>
  </svg>`;
}

export function inspectSeals(s, sum, life) {
  if (s.tool !== "select" || sum.cells !== 1 || s.hudMenu) return "";
  const hidden = s.hidden(), types = s.layerTypes;
  const items = [];
  for (const zone of sum.zones) {
    const layer = layerIdOf(zone, types);
    // Terrain already has its own icon in the toolbar. Permissions have
    // been applied by backend.states(); layer switches only affect paint.
    if (layer === "terrain") continue;
    const shown = isShown(layer, hidden);
    const type = s.typeById(zone.system.typeId);
    const name = zone.name || type?.name || s.t("ART.Card.unnamed");
    const label = name === type?.name || !type?.name ? name : name + " · " + type.name;
    const color = zone.system.style?.color ?? type?.style?.color;
    items.push({ id: zone.id, label: label + " · " + s.t(shown ? "ART.Obj.layerOn" : "ART.Obj.layerOff"), layer, shown, art: zoneSeal(type, color, layer) });
  }
  if (!items.length) return "";
  const badge=life?.readBadges();
  // Start with the realm at twelve o'clock, then follow the GM's layer order.
  items.sort((a, b) => Number(b.layer === "politics") - Number(a.layer === "politics"));
  // With marks on the hex the centre belongs to them, and the number takes a place of its own in the ring.
  const slots = items.length + (sum.marks?.length ? 1 : 0);
  const at = n => {
    const angle = 2 * Math.PI * n / slots;
    return `--dx:${Math.sin(angle).toFixed(5)};--dy:${(-Math.cos(angle)).toFixed(5)}`;
  };
  const buttons = items.map(({ id, label, art, shown }, i) => {
    return `<button type="button" class="art-seal-btn" data-action="hudDetails" data-id="${esc(id)}"
      data-layer-on="${shown}" aria-label="${esc(label)}" title="${esc(label)}" aria-pressed="${s.rightOpen && s.openId === id}"
      style="${at(i)}">${art}${badge?.(id)??""}</button>`;
  }).join("");
  const count = slots > items.length ? ` art-seal-aside" style="${at(items.length)}` : "";
  return `<div class="art-seals" data-count="${slots}"><span class="art-seal-count${count}">${items.length}</span>${buttons}</div>`;
}

// Return the vertical extent to keep clear of the quick inspection toolbar.
// On the edge or with very many zones, use a scrollable strip by the toolbar.
export function placeSeals(node, x, y, hw, hh, barHeight, width, height) {
  if (!node) return hh;
  const count = Number(node.dataset.count);
  const radius = Math.max(43, Math.min(115, Math.max(hw, hh) + 17), Math.ceil(37 * count / (2 * Math.PI)));
  const extent = radius + 20;
  const strip = count > 16 || Math.min(x, width - x, y, height - y) < extent + 6
    || Math.max(y, height - y) < extent + barHeight + 20;
  node.classList.toggle("art-seal-strip", strip);
  node.style.setProperty("--orbit", radius + "px");
  return strip ? hh + 42 : Math.max(hh, extent);
}
