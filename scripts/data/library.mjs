import { iconPath } from "./icons.mjs";
import { NEUTRAL_TYPES } from "../gen/pieces.mjs";

/** Типы ресурсов: метки. Недостающие добавляются в атлас при генерации. */
export const RESOURCE_TYPES = [
  { id: "res-grain", kind: "object", name: "Зерно", style: { icon: "modules/artarius/assets/icons/wheat.svg", color: "#f0d17a", size: 0.38, labelSize: 0 } },
  { id: "res-wood", kind: "object", name: "Древесина", style: { icon: "modules/artarius/assets/icons/wood-pile.svg", color: "#b98a57", size: 0.38, labelSize: 0 } },
  { id: "res-stone", kind: "object", name: "Камень", style: { icon: "modules/artarius/assets/icons/stone-pile.svg", color: "#c9c3b8", size: 0.38, labelSize: 0 } },
  { id: "res-iron", kind: "object", name: "Железо", style: { icon: "modules/artarius/assets/icons/anvil.svg", color: "#9fb3c8", size: 0.38, labelSize: 0 } },
  { id: "res-gold", kind: "object", name: "Золото", style: { icon: "modules/artarius/assets/icons/gold-bar.svg", color: "#ffd24a", size: 0.38, labelSize: 0 } },
  { id: "res-fish", kind: "object", name: "Рыба", style: { icon: "modules/artarius/assets/icons/fishing.svg", color: "#8fd0f0", size: 0.38, labelSize: 0 } }
];


// Keep generator and Azgaar IDs stable so templates remain usable after import.
const folders = [];
function folder(kind, key, name, color) {
  const id = "art-" + key;
  folders.push({ id, kind, name, color, sort: folders.length + 100 });
  return id;
}
const marks = [];
function group(key, name, color, entries, size = 0.53) {
  const parent = folder("object", key, name, color);
  for (const [image, title, id = "site-" + image, scale = size] of entries) {
    marks.push({ id, kind: "object", name: title, folder: parent,
      style: { icon: iconPath(image), color, size: scale, labelSize: scale < 0.45 ? 0 : 14 } });
  }
}
group("towns", "Поселения и власть", "#f2cd88", [
  ["capitol", "Столица", "capital", 0.72], ["house", "Хутор"], ["hut", "Хижина"], ["hill-fort", "Городище"],
  ["white-tower", "Башня"], ["watchtower", "Дозорная башня"], ["tower-flag", "Застава"], ["throne-king", "Резиденция"],
  ["scales", "Суд"], ["scroll-quill", "Посольство"], ["bookshelf", "Библиотека"]
]);
group("craft", "Ремёсла и торговля", "#e7a66f", [
  ["shop", "Рынок"], ["tavern-sign", "Таверна"], ["caravan", "Караван"], ["coins", "Казна"],
  ["barn", "Ферма"], ["windmill", "Мельница"], ["water-mill", "Водяная мельница"], ["mining", "Рудник"],
  ["hammer-nails", "Мастерская"], ["spinning-wheel", "Ткацкая слобода"], ["beehive", "Пасека"]
]);
group("harbors", "Порты и переправы", "#91cde2", [
  ["harbor-dock", "Гавань"], ["wooden-pier", "Пристань"], ["lighthouse", "Маяк"], ["stone-bridge", "Мост"],
  ["sailboat", "Паром"], ["galleon", "Флот"], ["pirate-flag", "Пиратская бухта"]
]);
group("roads", "Дороги и события", "#e69481", [
  ["crossroad", "Перекрёсток"], ["direction-signs", "Указатель"], ["campfire", "Привал"],
  ["scroll-unfurled", "Событие"], ["open-treasure-chest", "Сокровищница"], ["guards", "Патруль"],
  ["bandit", "Разбойники"], ["crossed-swords", "Место битвы"], ["skull-crossed-bones", "Опасность"]
]);
group("faith", "Вера и память", "#ebd18a", [
  ["church", "Церковь"], ["pagoda", "Монастырь"], ["shinto-shrine", "Священные врата"], ["fire-shrine", "Вечный огонь"],
  ["star-altar", "Алтарь"], ["obelisk", "Обелиск"], ["dolmen", "Дольмен"], ["totem", "Тотем"], ["tombstone", "Некрополь"]
]);
group("arcane", "Тайны и магия", "#c5a6ed", [
  ["crystal-ball", "Оракул"], ["cauldron", "Ведьмин котёл"], ["magic-swirl", "Аномалия"],
  ["rune-stone", "Рунный камень"], ["book-aura", "Архив заклинаний"], ["crystal-shrine", "Кристальный храм"],
  ["pointy-hat", "Обитель мага"], ["ghost", "Призраки"], ["kraken-tentacle", "Кракен"], ["griffin-symbol", "Гнездо грифона"]
]);
group("wilderness", "Дикая природа", "#9ac486", [
  ["volcano", "Вулкан"], ["peaks", "Перевал"], ["oak", "Древо мира"], ["mushrooms", "Грибная поляна"],
  ["wolf-howl", "Волчья стая"], ["bear-head", "Берлога"], ["deer", "Охотничьи угодья"], ["whale-tail", "Китовые воды"],
  ["bison", "Стадо бизонов"], ["eagle-head", "Орлиное гнездо"]
]);
group("hazards", "Стихии", "#ed8b72", [
  ["tornado", "Смерч"], ["flood", "Паводок"], ["falling-rocks", "Камнепад"], ["lava", "Лавовый поток"],
  ["fire-zone", "Лесной пожар"], ["snowflake-1", "Ледник"], ["whirlwind", "Шторм"]
]);
const resources = folder("object", "resources", "Ресурсы", "#e0bc79");
marks.push(...RESOURCE_TYPES.map(t => ({ ...t, folder: resources })));
for (const [icon, name, color] of [
  ["ore", "Руда", "#acb6c1"], ["coal-wagon", "Уголь", "#bfb2a5"], ["emerald", "Самоцветы", "#71d9ae"],
  ["crystal-cluster", "Кристаллы", "#bcb0ee"], ["cow", "Скот", "#d0a47c"], ["sheep", "Шерсть", "#efe1cc"],
  ["horse-head", "Лошади", "#dcab80"], ["grapes", "Виноград", "#cd95d4"], ["wine-bottle", "Вино", "#d97f92"],
  ["salt-shaker", "Соль", "#dfedef"], ["hot-spices", "Пряности", "#ef976c"], ["herbs-bundle", "Лекарственные травы", "#a9ce72"],
  ["honeycomb", "Мёд", "#f3bd56"], ["flax", "Лён", "#b6cbe3"], ["fruit-tree", "Фрукты", "#d6c470"]
]) {
  marks.push({ id: "res-" + icon, name, kind: "object", folder: resources, style: { icon: iconPath(icon), color, size: 0.38, labelSize: 0 } });
}
const poi = folder("object", "poi", "Нейтральные объекты", "#92b6a4");
marks.push(...NEUTRAL_TYPES.map(t => ({ ...t, name: t.id === "poi-ruins" ? "Древние руины" : t.name, folder: poi })));

const lines = [];
// Each stroke has its own widths, bends and rhythm in native renderer units.
function strokes(key, label, tint, entries) {
  const parent = folder("line", key, label, tint);
  for (const [id, name, color, widthStart, widthEnd, meander, dash = 0, gap = 0, outlineColor = ""] of entries) {
    const style = { color, widthStart, widthEnd, meander, dash, gap };
    if (outlineColor) Object.assign(style, { outlineColor, outlineWidth: 1 });
    const extra = key === "waters" ? { water: true } : key === "frontiers" ? { layerId: "politics" } : {};
    lines.push({ id, name, kind: "line", folder: parent, style, ...extra });
  }
}
strokes("waters", "Реки и каналы", "#71bcd4", [
  ["stream", "Ручей", "#86d9ec", 1, 3, 0.24], ["tributary", "Приток", "#5cb6de", 2, 5, 0.16],
  ["great-river", "Великая река", "#398dca", 5, 14, 0.18, 0, 0, "#204b75"],
  ["canal", "Канал", "#6dbbc9", 5, 5, 0, 0, 0, "#365e72"], ["dry-river", "Пересыхающая река", "#90c3c4", 2, 2, 0.19, 9, 4]
]);
strokes("landways", "Пути по суше", "#ddb681", [
  ["trail", "Тропа", "#b8a080", 2, 2, 0, 6, 8], ["highway", "Имперский тракт", "#ffe4ae", 6, 6, 0.02, 0, 0, "#6a422d"],
  ["caravan-way", "Караванный путь", "#e4a247", 3, 3, 0.06, 13, 5, "#754529"],
  ["pilgrim-way", "Путь паломников", "#efe1ad", 3, 3, 0.08, 2, 6], ["pass", "Горная тропа", "#d5c6b7", 2, 2, 0.12, 4, 4],
  ["tunnel", "Подземный ход", "#574653", 4, 4, 0, 10, 5, "#cdb997"]
]);
strokes("seaways", "Морские пути", "#94cce9", [
  ["searoute", "Морской путь", "#9fc3e8", 2, 2, 0, 4, 10], ["ferry", "Паромная переправа", "#fff4d8", 3, 3, 0, 5, 4],
  ["sail-route", "Судоходный путь", "#8ce1e0", 4, 4, 0.09, 14, 6], ["current", "Морское течение", "#489db5", 2, 7, 0.17]
]);
strokes("frontiers", "Рубежи", "#d07960", [
  ["province-border", "Граница области", "#ba744c", 2, 2, 0, 6, 3], ["disputed", "Спорный рубеж", "#d04559", 4, 4, 0, 10, 6],
  ["frontier-wall", "Стена", "#776c67", 6, 6, 0, 0, 0, "#342f31"], ["truce", "Линия перемирия", "#faeed3", 3, 3, 0, 12, 4, "#907367"]
]);
strokes("flows", "Магия и природа", "#bc92d9", [
  ["ley-line", "Поток силы", "#af76d9", 4, 4, 0.14, 0, 0, "#644493"], ["rift", "Разлом", "#c35642", 6, 2, 0.1, 0, 0, "#5e383c"],
  ["migration", "Путь миграции", "#95bc68", 3, 3, 0.13, 3, 8], ["veil", "Край марева", "#bcb9ee", 5, 5, 0.16, 8, 7]
]);
export const LIBRARY_TYPES = [...marks, ...lines];
export const LIBRARY_FOLDERS = folders;
export const lineFamily = id => {
  const t = lines.find(line => line.id === id);
  if (id === "river" || t?.water) return "river";
  return id === "border" || t?.folder === "art-frontiers" ? "border" : "road";
};

const norm = text => String(text ?? "").trim().toLowerCase().replaceAll("ё", "е");
/** Add missing templates only. Never edit, rename or refile existing types. */
export function libraryPlan(starters, types, existingFolders, kind, layers = [], starterLayers = []) {
  const ids = new Set(types.map(t => t.id));
  const names = new Set(types.filter(t => t.kind === kind && !t.personal).map(t => norm(t.name)));
  const add = starters.filter(t => t.kind === kind && !ids.has(t.id) && !names.has(norm(t.name)));
  const folders = [];
  const moved = new Map();
  for (const f of LIBRARY_FOLDERS.filter(f => f.kind === kind && add.some(t => t.folder === f.id))) {
    const target = existingFolders.find(x => x.kind === kind && x.id === f.id)
      ?? existingFolders.find(x => x.kind === kind && !x.parent && !x.layerId && norm(x.name) === norm(f.name));
    if (target) { moved.set(f.id, target.id); continue; }
    let id = f.id;
    while (existingFolders.some(x => x.id === id)) id += "-new";
    moved.set(f.id, id);
    folders.push({ ...f, id });
  }
  const addedLayers = [], mapped = new Map();
  let sort = layers.reduce((max, l) => Math.max(max, Number(l.sort) || 0), -1);
  if (kind === "area" || kind === "layer") {
    for (const layer of starterLayers) {
      if (kind === "area" && !add.some(t => t.layerId === layer.id)) continue;
      const match = layers.find(l => l.id === layer.id)
        ?? layers.find(l => norm(l.name) === norm(layer.name) && !starterLayers.some(s => s.id === l.id));
      if (match) mapped.set(layer.id, match.id);
      else addedLayers.push({ ...layer, sort: ++sort });
    }
  }
  return { folders, layers: addedLayers, types: add.map(t => ({
    ...t, ...(t.folder && { folder: moved.get(t.folder) }),
    ...(mapped.has(t.layerId) && { layerId: mapped.get(t.layerId) })
  })) };
}
