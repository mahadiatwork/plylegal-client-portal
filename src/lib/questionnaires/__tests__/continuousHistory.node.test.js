import test from "node:test";
import assert from "node:assert/strict";
import { getQuestionnairePageValidationIssues } from "../answers.js";

const dateFrom = { id: "f", answerKey: "date_from", type: "dateParts", label: "Date From" };
const page = {
  questions: [{
    id: "employment",
    answerKey: "employment_history",
    type: "repeater",
    label: "Employment history",
    metadata: { fields: [dateFrom], validation: { rules: [{ id: "continuousHistoryCoverage", field: "employment_history" }] } },
  }],
};
const draft = { profiles: [{ id: "p1", relationship: "main_applicant", birth_day: "1", birth_month: "January", birth_year: "2000" }] };
const row = (from, to) => ({
  date_from_day: from[0], date_from_month: from[1], date_from_year: from[2],
  ...(to ? { date_to_day: to[0], date_to_month: to[1], date_to_year: to[2] } : {}),
});
const run = (rows, d = draft) => getQuestionnairePageValidationIssues(page, { employment_history: rows }, { draft: d })
  .filter((issue) => issue.fieldName === "employment_history");

test("employment must run from birth to today without gaps", () => {
  assert.equal(run([row(["1", "January", "2000"])]).length, 0);
  assert.match(run([row(["1", "January", "2005"])])[0].message, /must start by 01 January 2000/);
  assert.match(run([row(["1", "January", "2000"], ["31", "December", "2009"]), row(["1", "January", "2012"])])[0].message, /Gap in employment history between 01 January 2010 and 31 December 2011/);
  assert.match(run([row(["1", "January", "2000"], ["31", "December", "2009"])])[0].message, /Gap in employment history/);
});

test("without a birth date the person is asked to complete it first", () => {
  assert.match(run([row(["1", "January", "2000"])], {})[0].message, /Complete the main applicant's date of birth/);
});

test("the birth date can come from the older details section", () => {
  const older = { protection_details: { birth_day: "1", birth_month: "January", birth_year: "2000" } };
  assert.equal(run([row(["1", "January", "2000"])], older).length, 0);
});

test("the rule is skipped when the list no longer asks for dates", () => {
  const noDates = { questions: [{ ...page.questions[0], metadata: { ...page.questions[0].metadata, fields: [{ id: "x", answerKey: "employer", type: "text", label: "Employer" }] } }] };
  assert.equal(getQuestionnairePageValidationIssues(noDates, { employment_history: [] }, { draft }).filter((issue) => issue.fieldName === "employment_history").length, 0);
});

test("an email rule checks the address only when its condition applies, and a phone rule needs at least one number", () => {
  const contact = {
    questions: [
      { id: "phones", answerKey: "after_hours", type: "text", metadata: { validation: { rules: [{ id: "atLeastOneWhenEquals", field: "after_hours", config: { field: "share_phones", value: "yes", fields: ["after_hours", "mobile"], message: "At least one phone number must be provided" } }] } } },
      { id: "mobile", answerKey: "mobile", type: "text" },
      { id: "email", answerKey: "shared_email", type: "text", metadata: { validation: { rules: [{ id: "emailFormat", field: "shared_email", config: { field: "share_email", value: "yes" } }] } } },
    ],
  };
  const issues = (values) => getQuestionnairePageValidationIssues(contact, values, {}).map((issue) => issue.message);
  assert.deepEqual(issues({ share_phones: "yes", after_hours: "", mobile: "" }), ["At least one phone number must be provided"]);
  assert.deepEqual(issues({ share_phones: "yes", after_hours: "", mobile: "0400" }), []);
  assert.deepEqual(issues({ share_phones: "no", after_hours: "", mobile: "" }), []);
  assert.deepEqual(issues({ share_email: "yes", shared_email: "nope" }), ["Invalid email address"]);
  assert.deepEqual(issues({ share_email: "yes", shared_email: "a@b.com" }), []);
  assert.deepEqual(issues({ share_email: "no", shared_email: "nope" }), []);
  assert.deepEqual(issues({ share_email: "yes", shared_email: "" }), []);
});

test("an at-least-one rule with no condition always applies (language abilities)", () => {
  const page = {
    questions: [
      { id: "speak", answerKey: "speak", type: "checkbox", metadata: { validation: { rules: [{ id: "atLeastOneWhenEquals", field: "speak", config: { fields: ["speak", "read", "write"], message: "Select at least one ability" } }] } } },
      { id: "read", answerKey: "read", type: "checkbox" },
      { id: "write", answerKey: "write", type: "checkbox" },
    ],
  };
  const issues = (values) => getQuestionnairePageValidationIssues(page, values, {}).map((issue) => issue.message);
  assert.deepEqual(issues({ speak: false, read: false, write: false }), ["Select at least one ability"]);
  assert.deepEqual(issues({ speak: false, read: true, write: false }), []);
});
