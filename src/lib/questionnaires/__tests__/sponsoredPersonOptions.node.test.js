import test from "node:test";
import assert from "node:assert/strict";
import { getQuestionnaireSponsoredPersonOptions } from "../sponsoredPersonOptions.js";
import { formatQuestionnaireColumnValue } from "../columnFormat.js";

test("people who could have been sponsored keep the old ids and wording", () => {
  const draft = {
    profiles: [
      { id: 1, relationship: "main_applicant", given_names: "Mia", family_name: "Chen" },
      { id: 2, relationship: "spouse", given_names: "Leo", family_name: "Chen" },
      { id: 3, relationship: "child", given_names: "Ava", family_name: "Chen" },
    ],
    familySponsor: { details: { family_members: [{ given_names: "Sam", family_name: "Park" }, { given_names: "NoSurname" }] } },
  };
  assert.deepEqual(getQuestionnaireSponsoredPersonOptions(draft).map((option) => [option.value, option.label]), [
    ["main-applicant", "Mia Chen (Main Applicant)"],
    ["spouse-partner", "Leo Chen (Spouse/Partner)"],
    ["child-0", "Ava Chen (Child)"],
    ["family-member-0", "Sam Park (Family Member)"],
  ]);
});

test("nobody is offered when no names are known", () => {
  assert.deepEqual(getQuestionnaireSponsoredPersonOptions({}), []);
});

test("the table shows the selected person's name, or the typed name", () => {
  const optionSources = { sponsoredPeople: [{ value: "child-0", label: "Ava Chen (Child)", name: "Ava Chen" }] };
  const column = { key: "selected_person", format: "sponsoredPersonName" };
  assert.equal(formatQuestionnaireColumnValue({ selected_person: "child-0" }, column, { optionSources }), "Ava Chen");
  assert.equal(formatQuestionnaireColumnValue({ given_names: "Sam", family_name: "Park" }, column, { optionSources }), "Sam Park");
  assert.equal(formatQuestionnaireColumnValue({}, column, { optionSources }), "");
});
