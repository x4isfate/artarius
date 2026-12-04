// 1.2.1: свой значок у отдельной метки поверх значка типа.
import { test } from "node:test";
import assert from "node:assert/strict";
import Studio from "../scripts/studio.mjs";
import MemoryBackend from "./harness/memory-backend.mjs";
import { resolveStyleOf } from "../scripts/canvas/style.mjs";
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
const LIB = "modules/artarius/assets/icons/church.svg";
const OWN = "worlds/test/my-icon.webp";

test("own icon of one mark beats the type icon and leaves other marks alone", async () => {
  const { studio } = setup();
  await place(studio, [[2, 2], [3, 3]]);
  const [a, b] = marks(studio);
  const typeIcon = resolveStyleOf(b, studio.types).icon;
  await studio.setMarkIcon(a.id, LIB);
  assert.equal(studio.stateOf(a.id).system.style.icon, LIB);
  assert.equal(studio.stateOf(a.id).system.style.tint, true, "значок библиотеки красится");
  assert.equal(resolveStyleOf(studio.stateOf(a.id), studio.types).icon, LIB);
  assert.equal(resolveStyleOf(studio.stateOf(b.id), studio.types).icon, typeIcon, "соседняя метка не тронута");
});

test("own file is not tinted by default; tint toggles per mark", async () => {
  const { studio } = setup();
  await place(studio, [[2, 2]]);
  const [a] = marks(studio);
  await studio.setMarkIcon(a.id, OWN);
  assert.equal(studio.stateOf(a.id).system.style.tint, false);
  await studio.setMarkTint(a.id, true);
  assert.equal(studio.stateOf(a.id).system.style.tint, true);
});

test("«Как у типа» drops own icon and tint; empty path does the same", async () => {
  const { studio } = setup();
  await place(studio, [[2, 2]]);
  const [a] = marks(studio);
  await studio.setMarkIcon(a.id, OWN);
  await studio.resetMarkIcon(a.id);
  const st = studio.stateOf(a.id).system.style ?? {};
  assert.equal(st.icon, undefined);
  assert.equal(st.tint, undefined);
  await studio.setMarkIcon(a.id, OWN);
  await studio.setMarkIcon(a.id, "  ");
  assert.equal(studio.stateOf(a.id).system.style.icon, undefined);
});

test("the icon goes to every selected mark when the edited one is selected, one undo", async () => {
  const { studio } = setup();
  await place(studio, [[2, 2], [3, 3], [4, 4]]);
  const [a, b, c] = marks(studio);
  studio.markSel = new Set([a.id, b.id]);
  await studio.setMarkIcon(a.id, LIB);
  assert.equal(studio.stateOf(b.id).system.style.icon, LIB);
  assert.notEqual(studio.stateOf(c.id).system.style?.icon, LIB, "невыбранная метка не тронута");
  await studio.undo();
  assert.equal(studio.stateOf(a.id).system.style?.icon, undefined);
  assert.equal(studio.stateOf(b.id).system.style?.icon, undefined);
  // Не из выбранных — меняется одна.
  await studio.setMarkIcon(c.id, LIB);
  assert.equal(studio.stateOf(a.id).system.style?.icon, undefined);
});

test("changing the type icon later asks about marks with their own icon", async () => {
  const { backend, studio } = setup();
  await place(studio, [[2, 2], [3, 3]]);
  const [a] = marks(studio);
  await studio.setMarkIcon(a.id, OWN);
  studio.openTypeForm("object", "city");
  studio.pickIcon(LIB);
  await studio.saveTypeForm();
  assert.equal(backend.asked.length, 1);
  assert.match(backend.asked[0].text, /значок/);
});

test("picker state opens and closes per mark", async () => {
  const { studio } = setup();
  await place(studio, [[2, 2]]);
  const [a] = marks(studio);
  studio.toggleMarkIcon(a.id);
  assert.equal(studio.markIconPick.id, a.id);
  studio.toggleMarkIcon(a.id);
  assert.equal(studio.markIconPick, null);
});

test("a player's icon change goes to the draft, the atlas stays as is", async () => {
  const { backend, studio } = setup();
  await place(studio, [[2, 2]]);
  const [a] = marks(studio);
  backend.switchUser("fire");
  await studio.setMarkIcon(a.id, LIB);
  assert.equal(backend.atlas.get(a.id).system.style?.icon, undefined, "атлас не тронут");
  assert.ok(backend.draftOps().some(op => op.id === a.id && op.state?.system.style.icon === LIB), "правка в черновике игрока");
});
