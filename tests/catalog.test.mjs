import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import Studio from "../scripts/studio.mjs";
import MemoryBackend from "./harness/memory-backend.mjs";
import { STARTER_TYPES } from "../scripts/constants.mjs";
import { LIBRARY_TYPES, LIBRARY_FOLDERS, lineFamily } from "../scripts/data/library.mjs";
import { baseItems } from "../scripts/data/aspects.mjs";
import { markerFrame } from "../scripts/canvas/glass.mjs";
import { lineDash } from "../scripts/canvas/style.mjs";

function checkIcon(path) {
  assert.match(path, /^modules\/artarius\/assets\/icons\/.+\.svg$/);
  assert.ok(existsSync(new URL("../" + path.slice("modules/artarius/".length), import.meta.url)), path);
  assert.ok(Number.isInteger(markerFrame(path)), path);
}

test("every additional template is selectable, with local art or a working stroke", () => {
  assert.equal(new Set(STARTER_TYPES.map(t => t.id)).size, STARTER_TYPES.length);
  for (const [kind, count] of [["object", 112], ["line", 26]]) {
    const list = STARTER_TYPES.filter(t => t.kind === kind);
    assert.equal(list.length, count);
    assert.equal(new Set(list.map(t => t.name.toLowerCase())).size, count);
  }
  for (const t of LIBRARY_TYPES) {
    assert.ok(LIBRARY_FOLDERS.some(f => f.kind === t.kind && f.id === t.folder), t.id);
    if (t.kind === "object") checkIcon(t.style.icon);
    else {
      assert.ok(t.style.widthStart > 0 && t.style.widthEnd > 0);
      assert.equal(lineFamily(t.id), t.water ? "river" : t.layerId === "politics" ? "border" : "road");
    }
  }
  const entries = baseItems();
  assert.equal(entries.length, 70);
  assert.equal(new Set(entries.map(b => b.system.key)).size, 70);
  for (const { group, system } of entries) {
    if (group) { checkIcon(system.icon); assert.ok(system.description); }
    if (system.steps) assert.ok(system.start >= (system.key === "hvon-learned" ? 0 : 1) && system.start <= system.steps);
  }
});

test("adding to an old atlas twice preserves names, styles, folders and custom equivalents", async () => {
  const b = new MemoryBackend();
  const custom = [{ id: "capital", kind: "object", name: "Двор", style: { color: "#012345" } },
    { id: "my-beacon", kind: "object", name: " МАЯК ", style: {} }];
  b.atlasTypes = structuredClone(custom);
  b.atlasFolders = [{ id: "owners", kind: "object", name: "Поселения и власть" }];
  const s = new Studio(b);
  await Promise.all([s.fillLibrary("object"), s.fillLibrary("object")]);
  assert.deepEqual(b.atlasTypes.slice(0, 2), custom);
  assert.equal(s.typeById("site-house").folder, "owners");
  assert.ok(!s.typeById("site-lighthouse"));
  assert.equal(s.typesOf("object").length, 112);
  assert.equal(s.typesOf("line").length, 0);
  await s.fillLibrary("line");
  const saved = structuredClone([b.atlasTypes, b.atlasFolders]);
  for (const kind of ["line", "object"]) {
    assert.equal(s.missingTypes(kind).length, 0);
    await s.fillLibrary(kind);
  }
  assert.deepEqual([b.atlasTypes, b.atlasFolders], saved);
});

test("renaming a path preserves its rhythm until a different pattern is chosen", async () => {
  const s = new Studio(new MemoryBackend());
  s.openTypeForm("line", "caravan-way");
  s.typeForm.name = "Южный путь";
  await s.saveTypeForm();
  assert.deepEqual(lineDash(s.typeById("caravan-way").style, 3), [13, 5]);
  s.openTypeForm("line", "caravan-way");
  s.typeForm.linePattern = "solid";
  await s.saveTypeForm();
  assert.deepEqual(lineDash(s.typeById("caravan-way").style, 3), [0, 0]);
});

test("partial aspect import, concurrent clicks and missing children are idempotent", async () => {
  const b = new MemoryBackend(), s = new Studio(b);
  await s.seedAspects("port");
  assert.equal(s.aspects().length, 3);
  const port = b.items.find(i => i.system.key === "port");
  port.name = "Порт мастера";
  await b.deleteAspect(b.items.find(i => i.system.parentId === port.id).id);
  await Promise.all([s.seedAspects(), s.seedAspects()]);
  assert.equal(s.aspects().length, 70);
  assert.equal(s.missingAspects().length, 0);
  assert.equal(s.aspects().filter(i => i.system.kind === "status").length, 58);
  for (const a of s.aspects().filter(i => i.system.kind === "aspect")) {
    assert.equal(s.aspects().filter(i => i.system.parentId === a.id).length, 2);
  }
  assert.equal(s.aspectById(port.id).name, "Порт мастера");
  const before = s.aspects();
  await s.seedAspects();
  assert.deepEqual(s.aspects(), before);
});

test("a custom aspect with the same name gets neither extra children nor duplicates", async () => {
  const b = new MemoryBackend(), s = new Studio(b);
  await b.saveAspect({ name: "Вольная гавань", system: { key: "", kind: "aspect" } });
  await s.seedAspects();
  assert.equal(s.aspects().length, 68);
  assert.equal(s.missingAspects().length, 0);
  assert.equal(s.aspects().filter(i => i.name === "Вольная гавань").length, 1);
});

test("player without creation rights cannot populate shared libraries", async () => {
  const b = new MemoryBackend();
  b.atlasTypes = []; b.atlasFolders = [];
  b.switchUser("fire");
  const s = new Studio(b);
  await s.fillLibrary("object");
  await s.fillLibrary("line");
  await s.seedAspects();
  assert.deepEqual([b.atlasTypes, b.atlasFolders, s.aspects()], [[], [], []]);
});
