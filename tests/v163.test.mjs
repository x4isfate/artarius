// 1.6.3: исправления по аудиту. Данные, права, отмена.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Studio from "../scripts/studio.mjs";
import MemoryBackend from "./harness/memory-backend.mjs";
import { pageOwnership } from "../scripts/data/access.mjs";
import { addToDraft, draftOps, settleOps } from "../scripts/review/ops.mjs";
import { remapFeatures, resizeLosses } from "../scripts/hex/dims.mjs";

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
/** Сломать запись: каждая следующая правка атласа падает, пока не вызовут вернувшуюся функцию. */
const breakWrites = backend => {
  const real = backend.commitOps;
  backend.commitOps = async () => { throw new Error("нет связи"); };
  return () => { backend.commitOps = real; };
};
const quiet = async fn => {
  const real = console.error;
  console.error = () => {};
  try { return await fn(); } finally { console.error = real; }
};
const state = (id, kind, geometry, more = {}) => ({ id, name: id, text: "", system: { kind, typeId: "x", geometry, ...more } });

/* A1 ------------------------------------------------------------------ */

test("A1: a hidden page is closed for players except those who may see it", () => {
  const users = [{ id: "u1", actorIds: ["a1"] }, { id: "u2", actorIds: ["a2"] }];
  const open = state("o", "object", {});
  assert.deepEqual(pageOwnership(open, [], users), { default: -1, u1: -1, u2: -1 });
  const secret = state("s", "object", {}, { visibility: { mode: "gm" } });
  assert.deepEqual(pageOwnership(secret, [], users), { default: 0, u1: 0, u2: 0 });
  const some = state("m", "object", {}, { visibility: { mode: "some", users: ["u2"] } });
  assert.deepEqual(pageOwnership(some, [], users), { default: 0, u1: 0, u2: -1 });
  const mine = state("d", "object", {}, { visibility: { mode: "gm" }, demiurges: ["a1"] });
  assert.equal(pageOwnership(mine, [], users).u1, -1, "демиург видит свой элемент");
  const byType = pageOwnership(open, [{ id: "x", visibility: { mode: "gm" } }], users);
  assert.equal(byType.default, 0, "скрытый тип закрывает страницу");
});

/* A3 ------------------------------------------------------------------ */

test("A3: losses are counted before the resize and match what the resize deletes", () => {
  const field = (cols, rows) => {
    const cells = [];
    for ( let i = 1; i <= rows; i++ ) for ( let j = 2; j < cols + 2; j++ ) cells.push([i, j]);
    return cells;
  };
  const before = { rect: { x: 0, y: 0 }, size: 100, cells: field(10, 10) };
  const after = { rect: { x: 0, y: 0 }, size: 100, cells: field(6, 5) };
  const keys = new Set(after.cells.map(String));
  const states = new Map([
    state("in", "object", { cell: [1, 2] }), state("out", "object", { cell: [10, 11] }),
    state("whole", "area", { cells: [[2, 3], [3, 4]] }), state("part", "area", { cells: [[2, 3], [9, 9]] }),
    state("lost", "area", { cells: [[8, 8], [9, 9]] }), state("line", "line", { points: [[0, 0], [900, 900]] })
  ].map(s => [s.id, s]));
  const { gone, cut } = resizeLosses(states, { cells: before.cells, dims: { cols: 6, rows: 5 } });
  const plan = remapFeatures(states, { before, after, center: ([i, j]) => ({ x: j, y: i }), inBounds: c => keys.has(String(c)) });
  assert.deepEqual(gone, plan.delete);
  assert.deepEqual(cut, ["part"]);
  assert.deepEqual(resizeLosses(states, { cells: before.cells, dims: { cols: 12, rows: 12 } }), { gone: [], cut: [] });
});

/* A6 ------------------------------------------------------------------ */

test("A6: deleting a layer is one undo step that brings back layer, types, folders and elements", async () => {
  const { backend, studio } = setup();
  studio.setTool("zone", { toggle: false });
  await backend.setLayers([...backend.layers(), { id: "mine", name: "Мой слой", exclusive: true }]);
  await backend.saveType({ id: "t-area", kind: "area", name: "Край", layerId: "mine", style: { color: "#112233" } });
  await backend.saveType({ id: "t-mark", kind: "object", name: "Веха", layerId: "mine", style: { color: "#112233" } });
  await backend.setFolders([...backend.folders(), { id: "f1", kind: "object", name: "Вехи", layerId: "mine" }]);
  await studio._commit([
    { action: "create", id: "z1", state: state("z1", "area", { cells: [[1, 1]] }, { typeId: "t-area", layerId: "mine" }) },
    { action: "create", id: "m1", state: state("m1", "object", { cell: [2, 2], x: 0, y: 0 }, { typeId: "t-mark", layerId: "mine" }) }
  ]);
  const before = JSON.stringify([backend.layers().map(l => l.id), backend.folders(), backend.atlasTypes, [...backend.atlas.values()].map(s => s.system.layerId)]);
  const steps = studio._history.length;
  await studio.deleteLayer("mine");
  assert.ok(!backend.layers().some(l => l.id === "mine"));
  assert.notEqual(studio.stateOf("z1").system.layerId, "mine");
  assert.equal(studio.stateOf("m1").system.layerId, "", "метка не держит ссылку на удалённый слой");
  assert.equal(studio._history.length, steps + 1, "одна запись Ctrl+Z");
  assert.equal(studio._history.at(-1).label, "layer");
  assert.equal(await studio.undo(), true);
  assert.equal(JSON.stringify([backend.layers().map(l => l.id), backend.folders(), backend.atlasTypes, [...backend.atlas.values()].map(s => s.system.layerId)]), before);
  await studio.redo();
  assert.ok(!backend.layers().some(l => l.id === "mine"));
  assert.ok(!backend.folders().some(f => f.layerId === "mine"));
});

/* A7 ------------------------------------------------------------------ */

test("A7: a failed write shows no success and keeps the selection and the form", async () => {
  const { backend, studio } = setup();
  await place(studio, [[2, 2]]);
  const [m] = marks(studio);
  const heal = breakWrites(backend);
  await quiet(async () => {
    studio.toast = null;
    studio.markSel.add(m.id);
    await studio.deleteMarks([m.id]);
    assert.equal(studio.toast, null, "нет сообщения об удалении");
    assert.ok(studio.markSel.has(m.id), "выбор остался");
    studio.setTool("line", { toggle: false });
    studio.line.typeId = studio.typesOf("line")[0].id;
    studio.line.points = [[0, 0], [100, 100]];
    studio.line.name = "Тракт";
    await studio.finishLine();
    assert.equal(studio.line.points.length, 2, "точки линии остались");
    assert.equal(studio.line.name, "Тракт");
    studio.setTool("zone", { toggle: false });
    studio.zone.typeId = studio.typesOf("area")[0].id;
    studio.zone.name = "Долина";
    studio.selection.set("3,3", [3, 3]);
    await studio.attach();
    assert.equal(studio.selection.size, 1, "выделение осталось");
    assert.equal(studio.zone.name, "Долина");
  });
  heal();
  await studio.attach();
  assert.equal(studio.selection.size, 0);
  assert.ok([...studio.states.values()].some(s => s.name === "Долина"));
});

test("A7: an undo toast appears only for what was really deleted", async () => {
  const { backend, studio } = setup();
  await place(studio, [[2, 2], [3, 3]]);
  const [a, b] = marks(studio);
  const real = backend.commitOps.bind(backend);
  backend.commitOps = async ops => {
    await real(ops.filter(op => op.id !== b.id));
    return { skipped: ops.filter(op => op.id === b.id).map(op => ({ op })) };
  };
  await studio.deleteMarks([a.id, b.id]);
  assert.match(studio.toast.text, /удалена/i);
  assert.ok(studio.states.has(b.id));
  backend.commitOps = real;
  await studio.undo();
  assert.deepEqual(marks(studio).map(s => s.id).sort(), [a.id, b.id].sort());
});

/* A8 ------------------------------------------------------------------ */

test("A8: a draft that returned to the atlas state disappears", async () => {
  const { backend, studio } = setup();
  await place(studio, [[2, 2]]);
  const [m] = marks(studio);
  backend.switchUser("fire");
  await studio.deleteMarks([m.id]);
  assert.equal(backend.draftOps().length, 1);
  await studio.undo();
  assert.equal(backend.draftOps().length, 0, "удалил и вернул: сдавать нечего");
  assert.ok(studio.states.has(m.id));
});

test("A8: delete and re-create with changes is an edit, not a creation", () => {
  const base = state("m", "object", { x: 1 }, { rev: 4 });
  let d = addToDraft({}, { action: "delete", id: "m", baseRev: 4 });
  d = addToDraft(d, { action: "create", id: "m", state: { ...base, name: "Новое имя" } });
  const [op] = settleOps(draftOps(d), id => (id === "m" ? base : undefined));
  assert.equal(op.action, "update");
  assert.equal(op.baseRev, 4);
});

/* A10 ----------------------------------------------------------------- */

test("A10: a failed card edit waits and is written later", async () => {
  const { backend, studio } = setup();
  await place(studio, [[2, 2]]);
  const [m] = marks(studio);
  const heal = breakWrites(backend);
  await quiet(async () => {
    studio.edit(m.id, s => { s.name = "Гавань"; });
    assert.equal(await studio.flush(), null);
  });
  assert.equal(studio.stateOf(m.id).name, "Гавань", "набранное не пропало");
  heal();
  await studio.flush();
  assert.equal(backend.atlas.get(m.id).name, "Гавань");
});

test("A10: Ctrl+Z after a failed edit discards that edit, not an older step", async () => {
  const { backend, studio } = setup();
  await place(studio, [[2, 2]]);
  const [m] = marks(studio);
  const heal = breakWrites(backend);
  await quiet(async () => {
    studio.edit(m.id, s => { s.name = "Гавань"; });
    await studio.flush();
  });
  heal();
  assert.equal(await studio.undo(), true);
  assert.ok(studio.states.has(m.id), "сама метка на месте");
  assert.notEqual(studio.stateOf(m.id).name, "Гавань");
});

test("A10: undo that failed to write can be repeated", async () => {
  const { backend, studio } = setup();
  await place(studio, [[2, 2]]);
  const [m] = marks(studio);
  await studio.deleteMarks([m.id]);
  const heal = breakWrites(backend);
  await quiet(async () => assert.equal(await studio.undo(), false));
  heal();
  assert.equal(await studio.undo(), true);
  assert.ok(studio.states.has(m.id));
});

test("A10: letters typed while the previous edit is being written are kept together with it", async () => {
  const { backend, studio } = setup();
  await place(studio, [[2, 2]]);
  const [m] = marks(studio);
  const real = backend.commitOps.bind(backend);
  let release;
  backend.commitOps = async ops => { await new Promise(r => { release = r; }); return real(ops); };
  studio.edit(m.id, s => { s.name = "Порт"; });
  const first = studio.flush();
  studio.edit(m.id, s => { s.text = "у моря"; });
  release();
  await first;
  backend.commitOps = real;
  await studio.flush();
  assert.equal(backend.atlas.get(m.id).name, "Порт");
  assert.equal(backend.atlas.get(m.id).text, "у моря");
});

test("A10: pending edits do not travel to another scene", async () => {
  const { backend, studio } = setup();
  backend.sceneId = "a";
  await place(studio, [[2, 2]]);
  const [m] = marks(studio);
  studio.edit(m.id, s => { s.name = "Гавань"; });
  backend.sceneId = "b";
  await studio.flush();
  assert.notEqual(backend.atlas.get(m.id).name, "Гавань");
  assert.equal(studio._pending.size, 0);
});

/* C ------------------------------------------------------------------- */

test("C4: a player's personal type edited by the GM stays with the player", async () => {
  const { backend, studio } = setup();
  backend.switchUser("fire");
  await backend.saveType({ id: "p1", kind: "object", name: "Костёр", style: { color: "#ff0000" } });
  backend.switchUser("gm");
  studio.openTypeForm("object", "p1");
  studio.typeForm.name = "Маяк";
  await studio.saveTypeForm();
  assert.ok(!backend.atlasTypes.some(t => t.id === "p1"), "в атлас тип не попал");
  assert.equal(backend.flags.fire.types[0].name, "Маяк");
});

test("C7: a quick mark ignores the name and text left in the marks window", async () => {
  const { studio } = setup();
  studio.setTool("mark", { toggle: false });
  studio.mark.name = "Черновое имя";
  studio.mark.text = "описание";
  studio.setTool("select", { toggle: false });
  studio.inspect([4, 4]);
  await studio.quickMark("city");
  const [m] = marks(studio);
  assert.notEqual(m.name, "Черновое имя");
  assert.equal(m.text ?? "", "");
});

test("C8: a click on the map with a list item open finishes the edit and works", async () => {
  const { studio } = setup();
  await place(studio, [[2, 2]]);
  const [m] = marks(studio);
  studio.setTool("mark", { toggle: false });
  studio.listEditor = m.id;
  studio.edit(m.id, s => { s.name = "Гавань"; });
  studio.pointerDown(studio.grid.center([6, 6]));
  studio.pointerUp?.(studio.grid.center([6, 6]));
  await studio.flush();
  assert.equal(studio.listEditor, null);
  assert.equal(studio.states.get(m.id).name, "Гавань");
  assert.ok(studio.selection.size || marks(studio).length > 1, "щелчок сработал");
});
