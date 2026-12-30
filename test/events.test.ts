import assert from "node:assert/strict";
import { test } from "node:test";
import { EVENTS, findEvent, groupFor } from "../src/lib/events.ts";

const tech = EVENTS[0].programGroups;

test("the default fair groups programs", () => {
  assert.equal(groupFor("Software Development, SAIT", tech), "Software Dev");
  assert.equal(groupFor("Computer Science", tech), "Software Dev");
  assert.equal(groupFor("Business Data Analytics", tech), "Data Analytics");
  assert.equal(groupFor("UI/UX", tech), "UX Design");
  assert.equal(groupFor("Nursing, SAIT", tech), "Nursing");
  assert.equal(groupFor("", tech), "Other");
});

test("keywords match only at the start of a word, and blank ones never match", () => {
  assert.equal(groupFor("Luxury Retail", tech), "Luxury Retail");
  assert.equal(groupFor("Nursing", [{ label: "Oops", keywords: ["", " "] }]), "Nursing");
});

test("another fair can have its own groups, including multi-word keywords", () => {
  const groups = [{ label: "IT", keywords: ["information tech"] }, { label: "Health", keywords: ["nurs"] }];
  assert.equal(groupFor("Information Technology, SAIT", groups), "IT");
  assert.equal(groupFor("Practical Nursing", groups), "Health");
});

test("findEvent uses the first fair when blank and refuses unknown ids", () => {
  assert.equal(findEvent(undefined), EVENTS[0]);
  assert.equal(findEvent(" "), EVENTS[0]);
  assert.equal(findEvent("career-fair-2026").name, "Career Fair 2026");
  assert.throws(() => findEvent("nope"), /career-fair-2026/);
});

test("every fair is set up correctly", () => {
  assert.equal(new Set(EVENTS.map((e) => e.id)).size, EVENTS.length, "ids must be unique");
  for (const e of EVENTS) {
    assert.match(e.id, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(e.name.trim());
    const labels = e.programGroups.map((g) => g.label);
    assert.equal(new Set(["All", ...labels]).size, labels.length + 1, "group labels must be unique, and not All");
    for (const list of [e.skills, e.certifications]) {
      assert.ok(list.length <= 60, "the resume API reads at most 60");
      assert.equal(new Set(list).size, list.length);
    }
    assert.deepEqual(JSON.parse(JSON.stringify(e)), e, "plain data only");
  }
});
