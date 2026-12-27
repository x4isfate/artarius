/** Мелочи для панелей на чистом DOM. */

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** Экранировать текст для вставки в HTML. */
export const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ESC[c]);

/**
 * Мягкие переносы в длинных русских словах: узкая плитка рвёт «Пересы-хающая» по слогу, а не где придётся.
 * Символ переноса не виден, пока слово помещается целиком.
 */
export const hyphenate = v => String(v ?? "").replace(/[а-яё]{9,}/gi, w =>
  w.replace(/(?<=[а-яё]{2})([аеёиоуыэюя])(?=[бвгджзклмнпрстфхцчшщ][аеёиоуыэюя][а-яё])|(?<=[а-яё][аеёиоуыэюя][бвгджзйклмнпрстфхцчшщ]ь?)(?=[бвгджзклмнпрстфхцчшщ][аеёиоуыэюя][а-яё])/gi, "$1\u00AD"));

/** HTML описания → простой текст для поля ввода. */
export function htmlToText(html) {
  const s = String(html ?? "");
  if ( !/[<&]/.test(s) ) return s;
  return s
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Атрибуты data-* из объекта. */
export function data(attrs) {
  return Object.entries(attrs).filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => ` data-${k}="${esc(v)}"`).join("");
}

/**
 * Заменить содержимое узла, если HTML поменялся. Фокус и курсор в поле ввода
 * сохраняются: поле находится заново по data-key.
 */
export function patch(node, html) {
  if ( node._html === html ) return false;
  node._html = html;
  const active = document.activeElement;
  const inside = active && node.contains(active) ? active : null;
  const key = inside?.dataset?.key;
  let sel = null;
  if ( inside && "selectionStart" in inside ) {
    try { sel = [inside.selectionStart, inside.selectionEnd]; } catch { sel = null; }
  }
  const scrolls = [...node.querySelectorAll("[data-scroll]")].map(el => [el.dataset.scroll, el.scrollTop]);
  keepSizes(node);
  node.innerHTML = html;
  applySizes(node);
  for ( const [k, top] of scrolls ) {
    const el = node.querySelector(`[data-scroll="${k}"]`);
    if ( el ) el.scrollTop = top;
  }
  if ( key ) {
    const again = node.querySelector(`[data-key="${CSS.escape(key)}"]`);
    if ( again ) {
      again.focus({ preventScroll: true });
      if ( sel && "setSelectionRange" in again ) {
        try { again.setSelectionRange(sel[0], sel[1]); } catch { /* не текстовое поле */ }
      }
    }
  }
  return true;
}

/**
 * Высота списков, которые тянут за угол (data-size): переживает перерисовку окна и перезапуск Foundry.
 * Хранится у каждого игрока в браузере; без хранилища просто живёт до перезагрузки.
 */
const SIZE_KEY = "artarius.sizes";
let sizes = null;
function loadSizes() {
  if ( sizes ) return sizes;
  sizes = new Map();
  try { for ( const [k, v] of Object.entries(JSON.parse(globalThis.localStorage?.getItem(SIZE_KEY) ?? "{}")) ) sizes.set(k, v); }
  catch { /* хранилище недоступно */ }
  return sizes;
}

/** Запомнить высоту, которую игрок задал спискам узла (тянул за угол). */
export function keepSizes(node) {
  const map = loadSizes();
  let dirty = false;
  for ( const el of node.querySelectorAll?.("[data-size]") ?? [] ) {
    const h = el.style.height;
    if ( h && map.get(el.dataset.size) !== h ) { map.set(el.dataset.size, h); dirty = true; }
  }
  if ( !dirty ) return;
  try { globalThis.localStorage?.setItem(SIZE_KEY, JSON.stringify(Object.fromEntries(map))); }
  catch { /* хранилище недоступно */ }
}

/** Вернуть спискам узла запомненную высоту. */
export function applySizes(node) {
  const map = loadSizes();
  for ( const el of node.querySelectorAll?.("[data-size]") ?? [] ) {
    const h = map.get(el.dataset.size);
    if ( h ) el.style.height = h;
  }
}

// Мастерская. Основные действия имеют собственные контуры на сетке 24 × 24.
const rubyPaths = {
  hexagon: "M12 2l9 5v10l-9 5-9-5V7zM12 7l4 2v6l-4 2-4-2V9z",
  eye: "M1 12l6-5 5-2 5 2 6 5-6 5-5 2-5-2zM12 8l4 4-4 4-4-4z",
  "eye-slash": "M2 2l20 20M9 6l3-1 5 2 6 5-4 4M5 9l-4 3 6 5 5 2 3-1",
  "book-open": "M2 5h6l4 2 4-2h6v13h-6l-4 2-4-2H2zM12 7v13",
  book: "M4 5l2-2h14v15H6l-2 2zm0 15 2 1h14M8 3v15m3-10h6m-6 4h4",
  smog: "M2 11l3-4h3l3-4h4l4 4 3 1v3H2zM3 16h10m3 0h5M7 20h12",
  star: "M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3z",
  gear: "M9 2h6l1 3 4 1 2 5-2 2 1 4-4 4-4-1-3 2-5-2-1-4-2-2 1-6 4-1zM12 8l4 2v4l-4 2-4-2v-4z",
  thumbtack: "M8 3h8v8l4 4H4l4-4zM12 15v7M6 3h12",
  "chevron-left": "M15 5l-7 7 7 7", "chevron-right": "M9 5l7 7-7 7",
  "chevron-down": "M5 9l7 7 7-7", "chevron-up": "M5 15l7-7 7 7",
  "rotate-left": "M8 5L2 11l6 6M3 11h11l5 2 2 5v2",
  "rotate-right": "M16 5l6 6-6 6M21 11H10l-5 2-2 5v2",
  "clock-rotate-left": "M2 4v6h6M3 10a9 9 0 1 1 2 8M12 7v5l4 2",
  "circle-question": "M12 2l7 3 3 7-3 7-7 3-7-3-3-7 3-7zM9 9a3 3 0 1 1 4 3l-1 2m0 3h.1",
  "grip-vertical": "M9 5h1m4 0h1M9 12h1m4 0h1M9 19h1m4 0h1",
  "ellipsis-vertical": "M11 5h2m-2 7h2m-2 7h2",
  "folder-plus": "M2 5h8l2 3h10v12H2zM9 14h6m-3-3v6",
  "arrow-pointer": "M4 3l16 10-7 1-4 7zM13 14l5 7",
  "draw-polygon": "M12 2l5 3v6l-5 3-5-3V5zM7 11l-5 3v6l5 3 5-3v-6m0 6 5 3 5-3v-6l-5-3",
  "location-dot": "M12 22L4 11V6l8-4 8 4v5zM12 6l3 3-3 3-3-3z",
  "biome-center": "M12 22V10M12 16Q2 16 2 6q10 0 10 10ZM12 12Q12 2 22 2q0 10-10 10Z",
  "circle-info": "M12 2l7 3 3 7-3 7-7 3-7-3-3-7 3-7zM11 11h1v6m-2 0h4m-2-10v1",
  "route": "M5 15l3 3-3 3-3-3zM19 3l3 3-3 3-3-3zM8 18c12 0-4-12 8-12",
  "layer-group": "M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
  scroll: "M5 6a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v3h-5m1-3v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-2h12v2a2 2 0 0 0 2 2M5 6v10M9 8h5m-5 4h4",
  "feather-pointed": "M4 14V5a2 2 0 0 1 2-2h6M4 6H2V4a1 1 0 0 1 2 0M16 15v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-2h10v2a2 2 0 0 0 2 2M8 16l9-10M10 13l1-5 5-5 6-1-1 6-3 3-4 1 1 1-5 1Z",
  pen: "M4 15L17 2l5 5-13 13-7 2zM14 5l5 5M4 15l5 5",
  paintbrush: "M8 13L20 2l2 2-10 13zM8 13c-5 0-3 6-6 8 6 1 10-1 10-4",
  check: "M3 12l6 6L21 5", plus: "M12 4v16M4 12h16", xmark: "M5 5l14 14M19 5L5 19",
  "bezier-curve": "M2 18Q12-8 22 18M6 5h12", "border-all": "M3 3h18v18H3zM3 12h18M12 3v18",
  "vector-square": "M3 3h5v5H3zM16 16h5v5h-5zM8 5h11v11M5 8v11h11",
  pencil: "M2 21l2-6L17 2l5 5L9 20zM14 5l5 5M4 15l5 5"
};

/** Собственный контур, шрифт Foundry или значок модуля. */
export const icon = (name, extra = "") => {
  const n = String(name);
  if (Object.hasOwn(rubyPaths, n)) {
    return `<svg class="art-ruby-icon ${esc(extra)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${rubyPaths[n]}"/></svg>`;
  }
  const cls = n.includes("fa-") || n.startsWith("art-") ? n : `fa-solid fa-${n}`;
  return `<i class="${esc(cls)}${extra ? ` ${extra}` : ""}" aria-hidden="true"></i>`;
};
