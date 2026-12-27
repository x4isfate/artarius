import test from "node:test";
import assert from "node:assert/strict";
import { STARTER_TYPES, STARTER_LAYERS } from "../scripts/constants.mjs";
import { LIBRARY_FOLDERS } from "../scripts/data/library.mjs";
import { BASE_ASPECTS, BASE_STATUSES } from "../scripts/data/statuses.mjs";
import { AZGAAR_TYPES, ARMY_TYPES, MARKER_TYPES } from "../scripts/import/azgaar.mjs";
import { NEUTRAL_TYPES, RECIPES } from "../scripts/gen/pieces.mjs";
import { TYPE_EN, LAYER_EN, FOLDER_EN, GROUP_EN, STATUS_EN, RECIPE_EN, baseEntry } from "../scripts/data/builtin-names.mjs";
import { localTypes, localLayers, localFolders } from "../scripts/data/localize.mjs";
import { baseItems } from "../scripts/data/aspects.mjs";
import { allIcons, searchIcons } from "../scripts/data/icons.mjs";
import { Boxes, bestShift } from "../scripts/geometry/label-spread.mjs";
import { crestSpot } from "../scripts/data/discovery.mjs";
import { hyphenate } from "../scripts/ui/dom.mjs";

const cyrillic = /[а-яё]/i;
function withLang(lang, fn) {
  const was = globalThis.game;
  globalThis.game = { ...was, i18n: { ...(was?.i18n ?? {}), lang } };
  try { return fn(); } finally { globalThis.game = was; }
}

test("Встроенные названия: у каждого типа, слоя, папки и статуса есть английское", () => {
  for ( const t of [...STARTER_TYPES, ...NEUTRAL_TYPES, ...AZGAAR_TYPES, ...ARMY_TYPES, ...MARKER_TYPES] ) assert.ok(TYPE_EN.has(t.id), `тип ${t.id}`);
  for ( const l of STARTER_LAYERS ) assert.ok(LAYER_EN.has(l.id), `слой ${l.id}`);
  for ( const f of LIBRARY_FOLDERS ) assert.ok(FOLDER_EN.has(f.id), `папка ${f.id}`);
  for ( const r of RECIPES ) assert.ok(RECIPE_EN[r.id], `рецепт ${r.id}`);
  for ( const b of [...BASE_STATUSES, ...BASE_ASPECTS, ...BASE_ASPECTS.flatMap(a => a.statuses)] ) {
    assert.ok(STATUS_EN[b.key], `статус ${b.key}`);
    assert.equal(!!STATUS_EN[b.key][1], !!b.description, `описание ${b.key}`);
    if ( b.group ) assert.ok(GROUP_EN.has(b.group), `группа ${b.group}`);
  }
});

test("Встроенные названия: переводятся в обе стороны, свои не трогаются", () => {
  const own = { id: "city", name: "Город-порт" }, mine = { id: "abc", name: "Лес" };
  withLang("en", () => {
    assert.equal(localTypes([{ id: "city", name: "Город" }])[0].name, "City");
    assert.equal(localTypes([{ id: "poi-ruins", name: "Руины" }])[0].name, "Ancient Ruins");
    assert.equal(localTypes([own])[0], own, "своё название мастера");
    assert.equal(localTypes([mine])[0], mine, "свой тип с обычным словом");
    assert.ok(!localTypes(STARTER_TYPES).some(t => cyrillic.test(t.name)));
    assert.ok(!localLayers(STARTER_LAYERS).some(t => cyrillic.test(t.name)));
    assert.ok(!localFolders(LIBRARY_FOLDERS).some(t => cyrillic.test(t.name)));
    assert.ok(!baseItems().some(b => cyrillic.test(b.name + b.group + b.system.description)));
    assert.ok(!allIcons().some(i => cyrillic.test(i.label)));
    assert.ok(searchIcons("hill fort").some(i => i.name === "hill-fort"));
  });
  withLang("ru", () => {
    assert.equal(localTypes([{ id: "city", name: "City" }])[0].name, "Город", "мир, сохранённый с английским интерфейсом");
    assert.deepEqual(localTypes(STARTER_TYPES), STARTER_TYPES);
    assert.equal(baseEntry(BASE_STATUSES[0]), BASE_STATUSES[0]);
  });
});

test("Подписи: зона уходит с метки на свободное место, без помех стоит на месте", () => {
  const boxes = new Boxes(100);
  const label = [{ x: 0, y: 0, w: 120, h: 24 }];
  assert.deepEqual(bestShift(label, [[0, -60], [0, 60]], boxes, 50), [0, 0]);
  boxes.add(0, 0, 60, 60);
  assert.deepEqual(bestShift(label, [[0, -60], [0, 60]], boxes, 50), [0, -60]);
  boxes.add(0, -60, 60, 40);
  assert.deepEqual(bestShift(label, [[0, -60], [0, 60]], boxes, 50), [0, 60]);
  assert.deepEqual(bestShift(label, [[0, 60], [300, 0]], boxes, 50, dx => (dx ? 1 : 0)), [0, 60], "не выходит из зоны");
  assert.equal(boxes.covered(0, 0, 60, 60), 3600);
});

test("Гербы: занимают гекс без метки, а без свободных гексов остаются у начального", () => {
  const center = ([i, j]) => ({ x: j * 10, y: i * 10 });
  const cells = [[0, 0], [0, 1], [0, 2]];
  assert.deepEqual(crestSpot(cells, [0, 1], new Set(), center), { cell: [0, 1], free: true });
  assert.deepEqual(crestSpot(cells, [0, 1], new Set(["0,1"]), center), { cell: [0, 0], free: true });
  assert.deepEqual(crestSpot(cells, [0, 1], new Set(["0,0", "0,1", "0,2"]), center), { cell: [0, 1], free: false });
  assert.equal(crestSpot([], undefined, new Set(), center), null);
});

test("Переносы: длинное русское слово делится по слогам, короткое и английское не трогаются", () => {
  assert.equal(hyphenate("Пересыхающая река").replaceAll("\u00AD", "-"), "Пере-сы-хаю-щая река");
  assert.equal(hyphenate("Крепость"), "Крепость");
  assert.equal(hyphenate("Archaeological"), "Archaeological");
});
