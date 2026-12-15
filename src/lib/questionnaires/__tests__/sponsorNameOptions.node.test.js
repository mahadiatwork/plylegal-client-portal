import test from "node:test";
import assert from "node:assert/strict";
import { getQuestionnaireSponsorNameOptions } from "../sponsorNameOptions.js";

test("sponsor names are offered: the sponsor first, then each complete other name", () => {
  const draft = { familySponsor: { details: { given_names: "Anna", family_name: "Lee", other_names: [{ given_names: "Anna Marie", family_name: "Smith" }, { given_names: "Only" }, {}] } } };
  assert.deepEqual(getQuestionnaireSponsorNameOptions(draft), [
    { value: "Anna Lee", label: "Anna Lee" },
    { value: "Anna Marie Smith", label: "Anna Marie Smith" },
  ]);
});

test("no sponsor details means no choices", () => {
  assert.deepEqual(getQuestionnaireSponsorNameOptions({}), []);
  assert.deepEqual(getQuestionnaireSponsorNameOptions({ familySponsor: { details: { other_names: "x" } } }), []);
});
