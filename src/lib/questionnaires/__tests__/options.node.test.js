import test from "node:test";
import assert from "node:assert/strict";
import { filterQuestionnaireOptions, hasConditionalOptions } from "../options.js";

const options = [
  { value: "Spouse/Partner", label: "Spouse/Partner" },
  { value: "Child", label: "Child", visibleIf: [{ field: "has_children", op: "notEquals", value: "No" }] },
  { value: "Parent", label: "Parent" },
];

test("choices with a condition are offered only when it matches", () => {
  assert.deepEqual(filterQuestionnaireOptions(options, { has_children: "No" }).map((option) => option.value), ["Spouse/Partner", "Parent"]);
  assert.deepEqual(filterQuestionnaireOptions(options, { has_children: "Yes" }).map((option) => option.value), ["Spouse/Partner", "Child", "Parent"]);
  assert.deepEqual(filterQuestionnaireOptions(options, {}).map((option) => option.value), ["Spouse/Partner", "Child", "Parent"]);
});

test("choices without conditions are never removed and non-lists pass through", () => {
  const plain = [{ value: "a", label: "A" }];
  assert.deepEqual(filterQuestionnaireOptions(plain, { anything: 1 }), plain);
  assert.equal(filterQuestionnaireOptions(undefined, {}), undefined);
  assert.equal(hasConditionalOptions(plain), false);
  assert.equal(hasConditionalOptions(options), true);
});
