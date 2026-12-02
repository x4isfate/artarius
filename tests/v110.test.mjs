// 1.1: правка целого типа, видимость типа, сортировка, порядок меток перетаскиванием, слои для меток и папки слоёв.
import { test } from "node:test";
import assert from "node:assert/strict";
import Studio from "../scripts/studio.mjs";
import MemoryBackend from "./harness/memory-backend.mjs";
import { canSee, visibleStates, isHidden, visibilityOf, hasOwnVisibility } from "../scripts/data/access.mjs";
import { changedStyleKeys, typeOverrides, resetOverrideOps, countByType } from "../scripts/data/type-edit.mjs";
import { sortTypes, sortFeatures, TYPE_SORTS, ON_MAP_SORTS } from "../scripts/data/sorting.mjs";
import { resolveStyleOf } from "../scripts/canvas/style.mjs";
import { blankState } from "../scripts/data/world.mjs";

const setup = () => {
  const backend = new MemoryBackend();
  const studio = new Studio(backend);
  return { backend, studio };
};
const marks = studio => [...studio.states.values()].filter(s => s.system.kind === "object");
const place = async (studio, cells, typeId = "city") => {
  studio.setTool("mark", { toggle: false });
  studio.mark.typeId = typeId;
  await studio.placeMarks(cells);
  studio.setTool("select", { toggle: false });
};
const mark = (id, typeId, extra = {}) => {
  const s = blankState({ id, kind: "object", typeId, geometry: { x: 0, y: 0, cell: [1, 1] } });
  Object.assign(s.system, extra);
  return s;
};

/* Видимость типа ------------------------------------------------------ */

test("a hidden type hides its objects; own visibility of an object wins over the type", () => {
  const types = [{ id: "camp", kind: "object", name: "Лагерь", visibility: { mode: "gm", users: [] } }, { id: "city", kind: "object", name: "Город" }];
  const plain = mark("a", "camp");
  const open = mark("b", "camp", { visibility: { mode: "open", users: [] } });
  const shown = mark("c", "camp", { visibility: { mode: "some", users: ["ice"] } });
  const own = mark("d", "city", { visibility: { mode: "gm", users: [] } });
  assert.ok(!canSee(plain, "ice", false, null, types), "тип скрыт — объект скрыт");
  assert.ok(canSee(plain, "ice", true, null, types), "мастер видит");
  assert.ok(canSee(open, "ice", false, null, types), "«все, несмотря на тип»");
  assert.ok(canSee(shown, "ice", false, null, types) && !canSee(shown, "sun", false, null, types), "свой список игроков сильнее типа");
  assert.ok(!canSee(own, "ice", false, null, types), "своё скрытие у видимого типа работает, как раньше");
  assert.ok(canSee(mark("e", "camp", { author: "ice" }), "ice", false, null, types), "автор видит своё");
  assert.ok(canSee(mark("f", "camp", { demiurges: ["a-ice"] }), "ice", false, ["a-ice"], types), "демиург видит всегда");
  assert.ok(isHidden(plain, types) && !isHidden(open, types) && !isHidden(plain), "полупрозрачность у мастера учитывает тип");
  assert.ok(!hasOwnVisibility(plain) && hasOwnVisibility(open));
  assert.deepEqual(visibilityOf(plain, types), { mode: "gm", users: [] });
  const states = new Map([plain, open, shown, own].map(s => [s.id, s]));
  assert.deepEqual([...visibleStates(states, "ice", false, null, types).keys()], ["b", "c"]);
});

test("a type with players: only them and the GM see its objects; the player list lives on the type", async () => {
  const { backend, studio } = setup();
  await place(studio, [[2, 2], [3, 3]], "village");
  studio.openTypeForm("object", "village");
  studio.setTypeVisMode("some");
  studio.toggleTypeVisUser("fire");
  await studio.saveTypeForm();
  assert.deepEqual(studio.typeById("village").visibility, { mode: "some", users: ["fire"] });
  backend.switchUser("fire");
  assert.equal(marks(studio).length, 2, "игрок из списка видит");
  backend.switchUser("sun");
  assert.equal(marks(studio).length, 0, "остальные — нет");
  backend.switchUser("gm");
  studio.openTypeForm("object", "village");
  assert.equal(studio.typeForm.visMode, "some", "форма помнит видимость типа");
  studio.setTypeVisMode("all");
  await studio.saveTypeForm();
  assert.equal(studio.typeById("village").visibility, undefined, "«Все» убирает видимость с типа");
});

/* Правка целого типа ---------------------------------------------------- */

test("changed keys and overrides: only fields the GM touched count", () => {
  assert.deepEqual(changedStyleKeys({ color: "#111", size: 0.6 }, { color: "#111", size: 0.8 }), ["size"]);
  assert.deepEqual(changedStyleKeys({ labelScale: 2 }, {}), ["labelScale"]);
  const states = new Map([
    ["a", mark("a", "city", { style: { size: 1.2, shape: "shield" } })],
    ["b", mark("b", "city", { style: { shape: "shield" } })],
    ["c", mark("c", "village", { style: { size: 1.2 } })]
  ]);
  const list = typeOverrides(states, "city", { keys: ["size"] });
  assert.deepEqual(list.map(x => x.state.id), ["a"], "только своя размерность, другой тип не трогаем");
  const [op] = resetOverrideOps(list);
  assert.deepEqual(op.state.system.style, { shape: "shield" }, "своя форма остаётся");
});

test("type form: size, cells and label for the whole type; hand-tuned marks follow on «Yes»", async () => {
  const { studio } = setup();
  await place(studio, [[2, 2], [3, 3], [4, 4]], "city");
  const [a, b] = marks(studio);
  studio.setField(a.id, "size", 1.4);
  studio.setField(a.id, "shape", "shield");
  studio.setField(b.id, "labelScale", 2);
  await studio.flush();
  studio.openTypeForm("object", "city");
  assert.equal(studio.typeFormOverrides().list.length, 0, "пока ничего не меняли, галочки нет");
  studio.typeForm.size = "0.9";
  studio.typeForm.cells = "2";
  const ov = studio.typeFormOverrides();
  assert.deepEqual(ov.list.map(x => x.state.id), [a.id], "размер меняли вручную только у одной");
  assert.deepEqual(ov.keys, ["size"]);
  await studio.saveTypeForm();
  const type = studio.typeById("city");
  assert.equal(type.style.size, 0.9);
  assert.equal(type.style.cells, 2);
  for ( const m of marks(studio) ) assert.equal(resolveStyleOf(m, studio.types).size, 0.9, "все метки типа одного размера");
  assert.equal(studio.stateOf(a.id).system.style.shape, "shield", "форму, которую не трогали, метка сохранила");
  // Ctrl+Z одной записью возвращает и тип, и метку.
  await studio.undo();
  assert.equal(studio.typeById("city").style.size, undefined);
  assert.equal(studio.stateOf(a.id).system.style.size, 1.4);
});

test("type form: answering «No» keeps own settings of a mark stronger than the type", async () => {
  const { backend, studio } = setup();
  await place(studio, [[2, 2], [3, 3]], "city");
  const [a] = marks(studio);
  studio.setField(a.id, "labelScale", 2);
  await studio.flush();
  studio.openTypeForm("object", "city");
  studio.typeForm.labelScale = "1.5";
  backend.chooseAnswer = "no";
  await studio.saveTypeForm();
  assert.equal(studio.stateOf(a.id).system.style.labelScale, 2);
  assert.equal(resolveStyleOf(studio.stateOf(a.id), studio.types).labelScale, 2);
});

test("type visibility change also clears own visibility of objects on «Yes»", async () => {
  const { backend, studio } = setup();
  await place(studio, [[2, 2], [3, 3]], "city");
  const [a] = marks(studio);
  studio.setVisibility(a.id, "some", ["ice"]);
  await studio.flush();
  studio.openTypeForm("object", "city");
  studio.setTypeVisMode("gm");
  const ov = studio.typeFormOverrides();
  assert.ok(ov.vis && ov.list.length === 1);
  await studio.saveTypeForm();
  assert.equal(studio.stateOf(a.id).system.visibility.mode, "all", "объект снова как у типа");
  backend.switchUser("ice");
  assert.equal(marks(studio).length, 0, "тип скрыт от всех игроков");
});

test("changing a zone type's layer moves its zones that were in the old layer, without asking", async () => {
  const { studio } = setup();
  studio.setTool("zone", { toggle: false });
  studio.zone.typeId = "realm";
  studio.selection.set("2,2", [2, 2]);
  await studio.attach();
  const zone = [...studio.states.values()].find(s => s.system.typeId === "realm");
  assert.equal(zone.system.layerId, "politics");
  studio.openTypeForm("area", "realm");
  studio.typeForm.layerId = "regions";
  assert.ok(!studio.typeFormOverrides().layer, "зона в прежнем слое типа своей не считается");
  await studio.saveTypeForm();
  assert.equal(studio.stateOf(zone.id).system.layerId, "regions", "зона переехала за типом");
});

/* Сортировка ------------------------------------------------------------ */

test("type tiles sort by name both ways, by count on the map and by recent use", () => {
  const list = [{ id: "b", name: "Башня" }, { id: "a", name: "арка" }, { id: "c", name: "Город 10" }, { id: "d", name: "Город 9" }];
  assert.deepEqual(sortTypes(list, "custom").map(t => t.id), ["b", "a", "c", "d"]);
  assert.deepEqual(sortTypes(list, "name").map(t => t.id), ["a", "b", "d", "c"], "регистр не важен, числа по-человечески");
  assert.deepEqual(sortTypes(list, "name-desc").map(t => t.id), ["c", "d", "b", "a"]);
  const counts = new Map([["c", 5], ["a", 2]]);
  assert.deepEqual(sortTypes(list, "count-desc", { counts }).map(t => t.id), ["c", "a", "b", "d"]);
  assert.deepEqual(sortTypes(list, "count-asc", { counts }).map(t => t.id), ["b", "d", "a", "c"]);
  assert.deepEqual(sortTypes(list, "recent", { recent: ["d", "a"] }).map(t => t.id), ["d", "a", "b", "c"]);
  assert.ok(TYPE_SORTS.includes("recent") && ON_MAP_SORTS.object.length === 3);
});

test("the on-map list sorts by name, size and newest; old objects without a date go last", () => {
  const z = (id, name, cells, created) => ({ id, name, system: { kind: "area", created, geometry: { cells } } });
  const list = [z("1", "Б", [[0, 0]], 5), z("2", "А", [[0, 0], [1, 1], [2, 2]], null), z("3", "В", [[0, 0], [1, 1]], 9)];
  assert.deepEqual(sortFeatures(list, "name").map(x => x.id), ["2", "1", "3"]);
  assert.deepEqual(sortFeatures(list, "name-desc").map(x => x.id), ["3", "1", "2"]);
  assert.deepEqual(sortFeatures(list, "size-desc").map(x => x.id), ["2", "3", "1"]);
  assert.deepEqual(sortFeatures(list, "newest").map(x => x.id), ["3", "1", "2"]);
});

test("the studio keeps the chosen order and counts types on the map; new objects get a creation time", async () => {
  const { studio } = setup();
  await place(studio, [[2, 2], [3, 3]], "village");
  assert.equal(countByType(studio.states).get("village"), 2);
  assert.ok(marks(studio).every(m => m.system.created > 0), "время создания пишется");
  studio.setTypeSort("object", "count-desc");
  assert.equal(studio.typeSort("object"), "count-desc");
  assert.equal(studio.sortedTypes("object", studio.typesOf("object"))[0].id, "village");
  studio.setTypeSort("object", "nonsense");
  assert.equal(studio.typeSort("object"), "count-desc", "чужое значение не ломает порядок");
  studio.pickType("object", "city");
  assert.equal(studio.recentTypes("object")[0], "city");
  studio.setOnMapSort("object", "size-desc");
  assert.equal(studio.onMapSort("object"), "name", "у меток нет размера");
});

/* Порядок меток на гексе ------------------------------------------------ */

test("dragging a mark onto a neighbour in its hex changes the order, not the place", async () => {
  const { studio } = setup();
  await place(studio, [[5, 5]], "city");
  await place(studio, [[5, 5]], "village");
  await place(studio, [[5, 5]], "city");
  const order = () => studio.contents().marks.map(m => m.id);
  studio.inspect([5, 5]);
  const [first, second, third] = order();
  // Третью тянем на первую: встаёт перед ней.
  studio.setTool("select", { toggle: false });
  const slots = studio.markSlots().slots;
  const at = id => slots.find(s => s.id === id);
  studio.pointerDown({ x: at(third).x, y: at(third).y });
  studio.pointerMove({ x: at(first).x, y: at(first).y });
  assert.equal(studio.markDropTarget()?.id, first, "кольцо у метки, на место которой встанет");
  await studio.pointerUp();
  assert.deepEqual(order(), [third, first, second]);
  const m = studio.stateOf(third);
  assert.deepEqual(m.system.geometry.cell, [5, 5], "гекс не поменялся");
  // Первую по порядку тянем на последнюю: встаёт после неё.
  assert.ok(await studio.dropMarkOnMark(third, second));
  assert.deepEqual(order(), [first, second, third]);
  assert.equal(await studio.dropMarkOnMark(first, first), false);
});

/* Слои --------------------------------------------------------------- */

test("a mark type can sit in a layer: hiding the layer hides its marks, as with lines", async () => {
  const { backend, studio } = setup();
  await place(studio, [[2, 2], [3, 3]], "city");
  await place(studio, [[4, 4]], "village");
  studio.openTypeForm("object", "city");
  studio.typeForm.layerId = "regions";
  await studio.saveTypeForm();
  assert.equal(studio.typeById("city").layerId, "regions");
  assert.equal(studio.layerContents("regions").nMarks, 2);
  assert.equal(studio.markSlots().slots.filter(s => s.id).length, 3);
  backend.toggleLayer("regions");
  assert.equal(studio.markSlots().slots.filter(s => s.id).length, 1, "метки слоя спрятаны");
  backend.toggleLayer("regions");
  backend.toggleLayer("@marks");
  assert.equal(studio.markSlots().slots.filter(s => s.id).length, 0, "общий переключатель «Метки» прячет всё");
});

test("layers live in any folder: «World», own folders and the built-in groups; drag moves them", async () => {
  const { studio } = setup();
  studio.newInFolder("layer", "@view:objects");
  assert.equal(studio.layerForm.folder, "@view:objects");
  assert.equal(studio.layerForm.exclusive, false, "слой для меток не делит гексы");
  studio.layerForm.name = "Города";
  await studio.saveLayerForm();
  const id = studio.layers.find(l => l.name === "Города").id;
  assert.deepEqual(studio.layersInView("objects").map(l => l.id), [id]);
  assert.ok(!studio.folderGroups("layer").some(g => g.items.some(l => l.id === id)), "в «Мире» его нет");
  assert.ok(studio.layerFolderChoices().some(c => c.id === "@view:lines"));
  // Перетащили на шапку «Реки и линии».
  const before = studio.layers.map(l => l.id);
  await studio.dropLayer(id, { folder: "@view:lines" });
  assert.deepEqual(studio.layersInView("lines").map(l => l.id), [id]);
  assert.deepEqual(studio.layers.map(l => l.id), before, "порядок рисования не поменялся");
  // Перетащили на строку «Местность»: встал перед ней и ушёл в её папку («Мир»).
  await studio.dropLayer(id, { folder: "@world", before: "terrain" });
  assert.equal(studio.layers[0].id, id);
  assert.equal(studio.layers[0].folder, undefined);
  assert.ok(studio.folderGroups("layer").find(g => g.id === "@world").items.some(l => l.id === id));
});

test("deleting a layer leaves its line and mark types without a layer", async () => {
  const { studio } = setup();
  studio.openTypeForm("object", "city");
  studio.typeForm.layerId = "regions";
  await studio.saveTypeForm();
  await studio.deleteLayer("regions");
  assert.equal(studio.typeById("city").layerId, undefined);
});
