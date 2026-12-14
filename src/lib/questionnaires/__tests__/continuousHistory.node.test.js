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
