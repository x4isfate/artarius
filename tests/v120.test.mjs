// 1.2: окно «Применить и к ним?», вложенные папки типов, свой порядок плиток и папок, папка в слое.
import { test } from "node:test";
import assert from "node:assert/strict";
import Studio from "../scripts/studio.mjs";
import MemoryBackend from "./harness/memory-backend.mjs";
import { orderedFolders, folderSubtree, canNest, folderLayerOf, withFolderLayers } from "../scripts/data/folders.mjs";
import { sortTypes } from "../scripts/data/sorting.mjs";
import { readFileSync } from "node:fs";

const lang = JSON.parse(readFileSync(new URL("../lang/ru.json", import.meta.url), "utf8"));
const setup = () => {
  const backend = new MemoryBackend({ lang });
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
const paint = async (studio, typeId, cell) => {
  studio.setTool("zone", { toggle: false });
  studio.zone.typeId = typeId;
  studio.zone.target = "new";
  studio.selection.clear();
  studio.selection.set(cell.join(","), cell);
  await studio.attach();
  studio.setTool("select", { toggle: false });
  return [...studio.states.values()].filter(s => s.system.typeId === typeId).at(-1);
};
const folder = (id, kind, extra = {}) => ({ id, kind, name: id, color: "#777777", ...extra });

/* Окно «Применить и к ним?» ------------------------------------------- */

test("saving a type asks Yes / No / Cancel only when some marks were changed by hand", async () => {
  const { backend, studio } = setup();
  await place(studio, [[2, 2], [3, 3]]);
  studio.openTypeForm("object", "city");
  studio.typeForm.cells = "2";
  await studio.saveTypeForm();
  assert.equal(backend.asked.length, 0, "своих значений нет — окно не нужно");
  const [a] = marks(studio);
  studio.setField(a.id, "labelScale", 2);
  await studio.flush();
  studio.openTypeForm("object", "city");
  studio.typeForm.labelScale = "1.5";
  await studio.saveTypeForm();
  assert.equal(backend.asked.length, 1);
  const q = backend.asked[0];
  assert.deepEqual(q.buttons.map(b => b.action), ["yes", "no", "cancel"]);
  assert.match(q.text, /вручную: 1 \(подпись\)/);
  assert.equal(studio.stateOf(a.id).system.style.labelScale, undefined, "«Да» снял своё значение");
});

test("Cancel in the dialog returns to the type form and saves nothing", async () => {
  const { backend, studio } = setup();
  await place(studio, [[2, 2]]);
  const [a] = marks(studio);
  studio.setField(a.id, "labelScale", 2);
  await studio.flush();
  studio.openTypeForm("object", "city");
  studio.typeForm.labelScale = "1.5";
  backend.chooseAnswer = "cancel";
  await studio.saveTypeForm();
  assert.ok(studio.typeForm, "форма открыта");
  assert.equal(studio.typeById("city").style?.labelScale, undefined, "тип не записан");
  assert.equal(studio.stateOf(a.id).system.style.labelScale, 2);
  backend.chooseAnswer = null;
  await studio.saveTypeForm();
  assert.ok(studio.typeForm, "закрыли окно крестиком — то же, что «Отмена»");
});

test("a zone in another layer than its type is asked about; zones in the old layer just follow", async () => {
  const { backend, studio } = setup();
  const z1 = await paint(studio, "realm", [2, 2]);
  const z2 = await paint(studio, "realm", [5, 5]);
  await studio._commit([{ action: "update", id: z2.id, state: { ...z2, system: { ...z2.system, layerId: "overlay" } } }]);
  studio.openTypeForm("area", "realm");
  studio.typeForm.layerId = "regions";
  backend.chooseAnswer = "no";
  await studio.saveTypeForm();
  assert.equal(backend.asked.length, 1);
  assert.match(backend.asked[0].text, /вручную: 1 \(слой\)/);
  assert.equal(studio.stateOf(z1.id).system.layerId, "regions");
  assert.equal(studio.stateOf(z2.id).system.layerId, "overlay", "«Нет»: своя зона осталась");
});

/* Дерево папок ------------------------------------------------------- */

test("folders form a tree: children follow their parent, loops and foreign parents go to the top", () => {
  const list = [
    folder("b", "object", { sort: 1 }), folder("a", "object", { sort: 0 }),
    folder("a1", "object", { parent: "a" }), folder("a1x", "object", { parent: "a1" }),
    folder("x", "object", { parent: "y" }), folder("y", "object", { parent: "x" }),
    folder("z", "object", { parent: "line-folder" }), folder("line-folder", "line")
  ];
  const tree = orderedFolders(list.filter(f => f.kind === "object"));
  assert.deepEqual(tree.map(f => `${f.id}:${f.depth}`), ["a:0", "a1:1", "a1x:2", "b:0", "x:0", "y:0", "z:0"]);
  assert.deepEqual([...folderSubtree(list, "a")].sort(), ["a", "a1", "a1x"]);
  assert.ok(!canNest(list, "a", "a1x"), "в свою подпапку нельзя");
  assert.ok(canNest(list, "a1x", "b"));
});

test("folder layer is inherited from the nearest parent; marks and lines without own layer take it", () => {
  const folders = [folder("top", "object", { layerId: "politics" }), folder("sub", "object", { parent: "top" }), folder("own", "object", { parent: "top", layerId: "regions" })];
  assert.equal(folderLayerOf(folders, "sub"), "politics");
  assert.equal(folderLayerOf(folders, "own"), "regions");
  const types = [
    { id: "a", kind: "object", folder: "sub" }, { id: "b", kind: "object", folder: "sub", layerId: "overlay" },
    { id: "c", kind: "area", folder: "sub", layerId: "terrain" }, { id: "d", kind: "object" }
  ];
  const out = withFolderLayers(types, folders);
  assert.equal(out[0].layerId, "politics");
  assert.equal(out[1].layerId, "overlay", "свой слой типа сильнее папки");
  assert.equal(out[2], types[2], "тип зоны не трогаем: ему слой записывается");
  assert.equal(out[3], types[3]);
});

test("custom order keeps saved positions, new types go last", () => {
  const list = [{ id: "a", name: "A", sort: 2 }, { id: "b", name: "B" }, { id: "c", name: "C", sort: 0 }, { id: "d", name: "D", sort: 1 }];
  assert.deepEqual(sortTypes(list, "custom").map(t => t.id), ["c", "d", "a", "b"]);
});

/* Перетаскивание папок и плиток ---------------------------------------- */

test("a folder moves into another folder, between neighbours, and never into its own subfolder", async () => {
  const { backend, studio } = setup();
  backend.atlasFolders = [folder("a", "object"), folder("b", "object"), folder("c", "object")];
  await studio.moveFolder("c", { parent: "a" });
  assert.equal(studio.folders().find(f => f.id === "c").parent, "a");
  assert.deepEqual(studio.folderTree("object").map(f => f.id), ["a", "c", "b"]);
  await studio.moveFolder("a", { parent: "c" });
  assert.equal(studio.folders().find(f => f.id === "a").parent, undefined, "папку в свою подпапку не кладём");
  assert.ok(backend.log.some(([lvl]) => lvl === "warn"));
  await studio.moveFolder("b", { before: "a" });
  assert.deepEqual(studio.folderTree("object").map(f => f.id), ["b", "a", "c"]);
  await studio.moveFolder("c", { after: "b" });
  assert.deepEqual(studio.folderTree("object").map(f => `${f.id}:${f.depth}`), ["b:0", "c:0", "a:0"], "c вышла наверх вслед за b");
  studio.undo && await studio.undo();
  assert.deepEqual(studio.folderTree("object").map(f => f.id), ["b", "a", "c"], "Ctrl+Z вернул папку");
});

test("a type tile moves into a folder and between tiles; the window switches to custom order", async () => {
  const { backend, studio } = setup();
  backend.atlasFolders = [folder("towns", "object")];
  studio.setTypeSort("object", "name");
  await studio.moveType("temple", { group: "towns" });
  assert.equal(studio.typeById("temple").folder, "towns");
  assert.equal(studio.typeSort("object"), "name", "просто перенос в папку порядок не меняет");
  await studio.moveType("city", { before: "temple" });
  assert.equal(studio.typeById("city").folder, "towns", "встал рядом — значит, в ту же папку");
  assert.equal(studio.typeSort("object"), "custom");
  const g = studio.folderGroups("object").find(x => x.id === "towns");
  assert.deepEqual(studio.sortedTypes("object", g.items).map(t => t.id), ["city", "temple"]);
  await studio.moveType("city", { after: "temple" });
  const g2 = studio.folderGroups("object").find(x => x.id === "towns");
  assert.deepEqual(studio.sortedTypes("object", g2.items).map(t => t.id), ["temple", "city"]);
  await studio.moveType("city", { group: "" });
  assert.equal(studio.typeById("city").folder, undefined, "обратно в корень");
});

test("players cannot drag types or folders", async () => {
  const { backend, studio } = setup();
  backend.atlasFolders = [folder("towns", "object"), folder("b", "object")];
  backend.switchUser("ice");
  await studio.moveType("city", { group: "towns" });
  await studio.moveFolder("b", { parent: "towns" });
  backend.switchUser("gm");
  assert.equal(studio.typeById("city").folder, undefined);
  assert.equal(studio.folders().find(f => f.id === "b").parent, undefined);
});

/* Папка в слое ------------------------------------------------------- */

test("a mark folder in a layer: its marks hide with the layer, a type with its own layer is asked about", async () => {
  const { backend, studio } = setup();
  backend.atlasFolders = [folder("towns", "object"), folder("small", "object", { parent: "towns" })];
  await studio.moveType("city", { group: "towns" });
  await studio.moveType("village", { group: "small" });
  await studio.backend.saveType({ ...studio.typeById("temple"), folder: "small", layerId: "overlay" });
  await place(studio, [[2, 2]], "city");
  await place(studio, [[4, 4]], "village");
  await place(studio, [[6, 6]], "temple");
  backend.chooseAnswer = "no";
  await studio.setFolderLayer("object", "towns", "politics");
  assert.equal(backend.asked.length, 1, "у «Храма» свой слой — спросили");
  assert.match(backend.asked[0].text, /типов: 1/);
  assert.equal(studio.folders().find(f => f.id === "towns").layerId, "politics");
  assert.equal(studio.typeById("village").layerId, undefined, "тип слоя не получил: берёт его у папки");
  assert.equal(studio.layerContents("politics").marks.map(t => t.id).sort().join(), "city,village");
  await backend.toggleLayer("politics");
  const left = studio.markSlots().slots.filter(s => s.id).map(s => studio.stateOf(s.id).system.typeId);
  assert.deepEqual(left, ["temple"], "метки папки спрятались вместе со слоем");
  await backend.toggleLayer("politics");
  backend.chooseAnswer = "yes";
  await studio.setFolderLayer("object", "towns", "");
  await studio.setFolderLayer("object", "towns", "regions");
  assert.equal(studio.typeById("temple").layerId, undefined, "«Да»: тип теперь со слоем папки");
  assert.equal(studio.layerTypes.find(t => t.id === "temple").layerId, "regions");
});

test("a zone folder in a layer moves its zone types and their zones; own zones only on «Yes»", async () => {
  const { backend, studio } = setup();
  backend.atlasFolders = [folder("states", "area")];
  await studio.backend.saveType({ ...studio.typeById("realm"), folder: "states" });
  const z1 = await paint(studio, "realm", [2, 2]);
  const z2 = await paint(studio, "realm", [6, 6]);
  await studio._commit([{ action: "update", id: z2.id, state: { ...z2, system: { ...z2.system, layerId: "overlay" } } }]);
  backend.chooseAnswer = "no";
  await studio.setFolderLayer("area", "states", "regions");
  assert.match(backend.asked[0].text, /типов: 1, зон: 1/);
  assert.equal(studio.typeById("realm").layerId, "politics", "«Нет»: тип со своим слоем остался");
  backend.chooseAnswer = "yes";
  await studio.setFolderLayer("area", "states", "");
  await studio.setFolderLayer("area", "states", "phenomena");
  assert.equal(studio.typeById("realm").layerId, "phenomena");
  assert.equal(studio.stateOf(z1.id).system.layerId, "phenomena", "зона пошла за типом");
  assert.equal(studio.stateOf(z2.id).system.layerId, "phenomena", "«Да»: и своя зона тоже");
  await studio.undo();
  assert.equal(studio.typeById("realm").layerId, "politics", "Ctrl+Z вернул тип");
  assert.equal(studio.stateOf(z1.id).system.layerId, "politics");
});

test("a new type in a folder with a layer starts in that layer; deleting the layer frees the folder", async () => {
  const { backend, studio } = setup();
  backend.atlasFolders = [folder("states", "area", { layerId: "regions" }), folder("towns", "object", { layerId: "regions" })];
  studio.newInFolder("area", "states");
  assert.equal(studio.typeForm.layerId, "regions");
  studio.newInFolder("object", "towns");
  assert.equal(studio.typeForm.layerId, "", "метка берёт слой у папки сама");
  await studio.deleteLayer("regions");
  assert.ok(studio.folders().every(f => !f.layerId), "папки остались без слоя");
});
