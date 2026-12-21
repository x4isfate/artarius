import { test } from "node:test";
import assert from "node:assert/strict";
import { STARTER_TYPES, STARTER_LAYERS } from "../scripts/constants.mjs";
import { ZONE_TYPES, ZONE_LAYERS } from "../scripts/data/zone-library.mjs";
import { inspectSeals, placeSeals } from "../scripts/ui/zone-seals.mjs";
import { isShown } from "../scripts/data/view.mjs";
import Studio from "../scripts/studio.mjs";
import MemoryBackend from "./harness/memory-backend.mjs";

function oldAtlas() {
  const b = new MemoryBackend();
  b.atlasTypes = b.atlasTypes.filter(t => !ZONE_TYPES.some(z => z.id === t.id));
  b.atlasLayers = b.atlasLayers.filter(l => !ZONE_LAYERS.some(z => z.id === l.id));
  return b;
}

test("area library adds only missing layers, reuses named layers and preserves custom styles", async () => {
  const b = oldAtlas();
  b.atlasLayers.push({ id: "mine", name: " МАГИЯ ", exclusive: true, opacity: 0.25, sort: 22 });
  b.atlasTypes.push({ id: "own", kind: "area", name: " МАРЕВО ", layerId: "mine", style: { color: "#123456" } });
  const old = structuredClone(b.atlasTypes);
  const s = new Studio(b);
  assert.equal(s.missingTypes("layer").length, 9);
  assert.equal(s.missingTypes("area").length, 49);
  b.switchUser("fire");
  await s.fillLibrary("area");
  await s.fillLibrary("layer");
  assert.deepEqual(b.atlasTypes, old);
  assert.equal(s.layers.length, 6);
  b.switchUser("gm");
  await Promise.all([s.fillLibrary("area"), s.fillLibrary("area")]);
  assert.equal(s.typeById("area-ley").layerId, "mine");
  assert.ok(!s.typeById("area-veil"));
  assert.deepEqual(b.atlasTypes.slice(0, old.length), old);
  assert.equal(s.layers.find(l => l.id === "mine").opacity, 0.25);
  assert.equal(s.layers.length, 15);
  assert.equal(s.missingTypes("layer").length + s.missingTypes("area").length, 0);
});

test("zone templates are usable and presets retain terrain and hide unrelated zones", async () => {
  const s = new Studio(new MemoryBackend());
  assert.equal(STARTER_LAYERS.length, 15);
  assert.equal(STARTER_TYPES.filter(t => t.kind === "area").length, 73);
  for (const t of ZONE_TYPES) {
    assert.ok(s.layers.some(l => l.id === t.layerId));
    assert.match(t.style.color, /^#[0-9a-f]{6}$/i);
    assert.ok(t.style.alpha > 0 && t.style.alpha <= 0.1);
  }
  for (const [preset, shown] of [["commerce", "art-trade"], ["conflict", "art-war"], ["arcane", "art-magic"]]) {
    await s.applyPreset(preset);
    assert.equal(s.activePreset(), preset);
    assert.ok(isShown(shown, s.hidden()) && isShown("terrain", s.hidden()));
    assert.ok(!isShown("art-climate", s.hidden()));
  }
  await s.applyPreset("terrain");
  assert.ok(ZONE_LAYERS.every(l => !isShown(l.id, s.hidden())));
});

test("inspection shows inactive layers but excludes private zones and counts terrain separately", async () => {
  const b = new MemoryBackend(), s = new Studio(b);
  const cell = [3, 5];
  s.setTool("select", { toggle: false });
  for (const id of ["forest", "area-front", "area-ley", "area-ore"]) {
    s.pickType("area", id);
    await s.attach([cell]);
  }
  const magic = [...b.atlas.values()].find(z => z.system.typeId === "area-ley");
  assert.equal(magic.system.style.color, s.typeById("area-ley").style.color);
  magic.system.visibility = { mode: "gm" };
  s.inspect(cell);
  assert.match(inspectSeals(s, s.summary()), /data-count="3"/);
  b.switchUser("fire");
  b.setHidden(["art-war"]);
  const html = inspectSeals(s, s.summary());
  assert.match(html, /data-count="2"/);
  assert.match(html, /data-layer-on="false" aria-label="Зона боёв/);
  assert.match(html, /data-layer-on="true" aria-label="Рудный бассейн/);
  assert.match(html, /Рудный бассейн/);
  assert.doesNotMatch(html, /Магическая жила/);
});

test("a large selection or a clipped orbit switches to a strip", () => {
  let strip;
  const node = { dataset: {count: "10"}, classList: {toggle: (_,v) => { strip = v; }}, style: {setProperty() {}} };
  const extent = x => placeSeals(node, x, 300, 40, 45, 50, 900, 600);
  assert.ok(extent(400) > 60 && !strip);
  extent(15);
  assert.ok(strip);
  node.dataset.count = "25";
  extent(400);
  assert.ok(strip);
});
