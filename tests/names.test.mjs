import test from "node:test";
import assert from "node:assert/strict";
import { cultures, nameTarget, suggestNames } from "../scripts/gen/names.mjs";
import { markDetail } from "../scripts/data/mark-layout.mjs";

test("D20: five fresh variants per culture, type and segment", () => {
  const targets = ["city", "hamlet", "fort", "realm", "region", "river", "road", "border",
    "river-part", "road-part", "border-part"];
  for (const culture of cultures) for (const target of targets) {
    const first = suggestNames(target, culture, [], [], () => 0);
    const next = suggestNames(target, culture, [first[0].toUpperCase()], first.slice(1), () => 0);
    assert.equal(new Set([...first, ...next]).size, 10);
    assert.ok(next.every(n => /^[А-ЯЁ][а-яёА-ЯЁ ]+$/.test(n)));
  }
  assert.equal(nameTarget("line", "river", true), "river-part");
  assert.equal(nameTarget("line", "river"), "river");
  assert.equal(nameTarget("object", "fortress"), "fort");
  assert.equal(nameTarget("area", "realm"), "realm");
});

test("glass mark priority is shared by drawing and pointer selection", () => {
  const rank = (typeId, links = []) => markDetail({ system: { typeId, links } });
  assert.equal(rank("city", [{ role: "столица" }]), 1);
  assert.equal(rank("city"), 2);
  assert.equal(rank("village"), 3);
  assert.equal(rank("res-wood"), 4);
});
