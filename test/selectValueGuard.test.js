import assert from "node:assert/strict";
import { test } from "node:test";
import { isSpuriousEmptySelectChange } from "../src/lib/selectValueGuard.js";

test("an empty change while a saved value is set is the spurious Radix event", () => {
  assert.equal(isSpuriousEmptySelectChange("", "parent"), true);
  assert.equal(isSpuriousEmptySelectChange("", "03"), true); // legacy value outside the option list
});

test("real selections and genuinely empty controls pass through", () => {
  assert.equal(isSpuriousEmptySelectChange("Married", "Never Married"), false);
  assert.equal(isSpuriousEmptySelectChange("Married", ""), false);
  assert.equal(isSpuriousEmptySelectChange("", ""), false);
  assert.equal(isSpuriousEmptySelectChange("", undefined), false); // uncontrolled
  assert.equal(isSpuriousEmptySelectChange("", null), false);
});
