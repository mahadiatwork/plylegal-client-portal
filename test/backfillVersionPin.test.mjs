import test from "node:test";
import assert from "node:assert/strict";
import { planPins, selectActive, PIN_FIELD } from "../scripts/backfill-questionnaire-version-pin.mjs";

const defs = [
  { id: "tw-482", status: "active", visaType: "temporary-work", visaContexts: ["482"], revision: 7 },
  { id: "tw-186", status: "active", visaType: "temporary-work", visaContexts: ["186"], revision: 3 },
  { id: "prot", status: "active", visaType: "protection", visaContexts: [], revision: 5 },
  { id: "prot-draft", status: "draft", visaType: "protection", visaContexts: [], revision: 9 },
];
const NOW = new Date("2026-12-11T00:00:00Z");

test("marks started clients with the active version for their visa", () => {
  const plan = planPins([
    { applicationId: "a1", application: { visaTypeCode: "temporary-work" }, draft: { started: true, visaContext: "482" } },
    { applicationId: "a2", application: { visaTypeCode: "protection" }, draft: { started: true } },
  ], defs, NOW);
  assert.deepEqual(plan.stamp.map((s) => [s.applicationId, s.pin.id, s.pin.revision]), [["a1", "tw-482", 7], ["a2", "prot", 5]]);
  assert.equal(plan.stamp[0].pin.source, "backfill");
});

test("never marks a draft questionnaire as the version", () => {
  assert.equal(selectActive(defs, { visaType: "protection", visaContext: "" }).id, "prot");
});

test("skips clients not started, already marked, or unclear", () => {
  const plan = planPins([
    { applicationId: "n1", application: {}, draft: null },
    { applicationId: "n2", application: { visaTypeCode: "protection" }, draft: { started: false } },
    { applicationId: "p1", application: { visaTypeCode: "protection" }, draft: { started: true, [PIN_FIELD]: { id: "prot", revision: 2 } } },
    { applicationId: "x1", application: { visaTypeCode: "temporary-work" }, draft: { started: true } },
    { applicationId: "x2", application: { visaTypeCode: "partner" }, draft: { started: true } },
  ], defs, NOW);
  assert.equal(plan.stamp.length, 0);
  assert.equal(plan.notStarted.length, 2);
  assert.equal(plan.alreadyPinned.length, 1);
  assert.equal(plan.needsAttention.length, 2);
});
