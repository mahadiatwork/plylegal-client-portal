import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  QUESTIONNAIRE_VERSION_PIN_FIELD,
  applyVersionPin,
  beginVersionPinResolution,
  createVersionPin,
  getLastResolvedDefinition,
  noteResolvedDefinition,
  readVersionPin,
  resetVersionPinState,
  setActiveVersionPin,
  waitForVersionPin,
} from "../src/lib/questionnaires/versionPin.js";

afterEach(() => resetVersionPinState());

const published = { id: "questionnaire-abc", revision: 7, visaType: "partner", visaContexts: [], status: "active" };

test("a pin is built from a published definition and read back from a draft", () => {
  const pin = createVersionPin(published, new Date("2026-12-11T00:00:00Z"));
  assert.deepEqual(pin, { id: "questionnaire-abc", revision: 7, visaType: "partner", visaContexts: [], pinnedAt: "2026-12-11T00:00:00.000Z" });
  assert.deepEqual(readVersionPin({ [QUESTIONNAIRE_VERSION_PIN_FIELD]: pin }), pin);
});

test("malformed or missing pins are ignored, never trusted", () => {
  for (const value of [null, undefined, "x", {}, { id: "../etc", revision: 1 }, { id: "ok", revision: -1 }, { id: "ok", revision: 1.5 }, { id: "ok", revision: "NaN" }]) {
    assert.equal(readVersionPin({ [QUESTIONNAIRE_VERSION_PIN_FIELD]: value }), null);
  }
  assert.equal(createVersionPin(null), null);
  assert.equal(readVersionPin(undefined), null);
});

test("without a pin nothing changes: new clients get the active version", () => {
  const args = { visaType: "partner" };
  assert.equal(applyVersionPin(args), args);
});

test("a pinned client asks for exactly the version they started", () => {
  setActiveVersionPin(createVersionPin(published));
  assert.deepEqual(applyVersionPin({ visaType: "partner" }), { visaType: "partner", definitionId: "questionnaire-abc", revision: 7, pinned: true });
});

test("a pin never applies to a different visa type or visa context", () => {
  setActiveVersionPin(createVersionPin({ ...published, visaType: "temporary-work", visaContexts: ["482"] }));
  const other = { visaType: "partner" };
  assert.equal(applyVersionPin(other), other);
  const wrongContext = { visaType: "temporary-work", visaContext: "186" };
  assert.equal(applyVersionPin(wrongContext), wrongContext);
  const noContext = { visaType: "temporary-work" };
  assert.equal(applyVersionPin(noContext), noContext);
  assert.equal(applyVersionPin({ visaType: "temporary-work", visaContext: "482" }).pinned, true);
});

test("an explicit definition request (admin preview) is never overridden by a pin", () => {
  setActiveVersionPin(createVersionPin(published));
  const args = { definitionId: "draft-being-previewed", visaType: "partner" };
  assert.equal(applyVersionPin(args), args);
});

test("the newest current definition is remembered so a start can pin it", () => {
  noteResolvedDefinition({ id: "no-revision" });
  assert.equal(getLastResolvedDefinition(), null);
  noteResolvedDefinition(published);
  assert.equal(getLastResolvedDefinition().revision, 7);
  resetVersionPinState();
  assert.equal(getLastResolvedDefinition(), null);
});

test("the first questionnaire request waits for the draft, then continues", async () => {
  const finish = beginVersionPinResolution();
  let released = false;
  const waiting = waitForVersionPin().then(() => { released = true; });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(released, false);
  finish();
  await waiting;
  assert.equal(released, true);
  await waitForVersionPin(); // nothing pending: returns immediately
});
