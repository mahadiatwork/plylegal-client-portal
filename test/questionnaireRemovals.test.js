import assert from "node:assert/strict";
import { test } from "node:test";
import { createQuestionnaireRemovalPolicy, withRemovedQuestionDescriptors } from "../src/lib/questionnaires/removals.js";
import { getQuestionnairePageSavedValues, getQuestionnairePageValidationIssues } from "../src/lib/questionnaires/answers.js";

const field = (key, extra = {}) => ({ id: key, answerKey: key, label: key, type: "text", ...extra });
const date = field("birth", { type: "dateParts", parts: { day: "birth_day", month: "birth_month", year: "birth_year" } });
const page = { questions: [field("name"), field("rows", { type: "repeater", metadata: { fields: [field("name")], removedQuestions: [date] } })], metadata: { removedQuestions: [field("country", { required: true })] } };

test("removed controls and errors are scoped to the correct record, including date parts", () => {
  const root = createQuestionnaireRemovalPolicy(page);
  assert.equal(root.isRemoved("input-country"), true);
  assert.equal(root.isRemoved("birth_day"), false);
  assert.equal(root.isRemoved("rows.0.birth_month"), true);
  const row = createQuestionnaireRemovalPolicy(page, "rows");
  assert.equal(row.isRemoved("select-birth-day"), true);
  assert.equal(row.isRemoved("name"), false);
  assert.deepEqual(root.filterErrors({ country: { message: "required" }, name: { message: "required" }, rows: [{ birth_year: { message: "invalid" }, name: { message: "required" } }] }), {
    name: { message: "required" }, rows: { 0: { name: { message: "required" } } },
  });
});

test("preservation never revives a deleted row or shifts its removed answers to another row", () => {
  const policy = createQuestionnaireRemovalPolicy(page);
  const existing = { country: "Canada", rows: [{ name: "First", birth_day: "01" }, { name: "Second", birth_day: "02" }] };
  const candidate = { country: "", rows: [{ name: "Second", birth_day: "02" }] };
  assert.deepEqual(policy.preserveValues(existing, candidate), { ...candidate, country: "Canada" });
  const rowPolicy = createQuestionnaireRemovalPolicy(page, "rows");
  assert.deepEqual(rowPolicy.preserveValues(existing.rows[1], { name: "Edited", birth_day: "" }, true), { name: "Edited", birth_day: "02" });
});

test("restoring a question makes it editable and removes duplicate copy descriptors", () => {
  const restored = { ...page, questions: [...page.questions, field("country")] };
  assert.equal(createQuestionnaireRemovalPolicy(restored).isRemoved("country"), false);
  assert.equal(withRemovedQuestionDescriptors(restored).questions.filter((question) => question.id === "country").length, 1);
});

test("workflow removal policies preserve stored nested member fields", () => {
  const workflow = { metadata: { adminCompositePage: true }, questions: [field("members", { type: "repeater", metadata: { fields: [field("relationship")], removedQuestions: [field("passport_family_name")] } })] };
  const policy = createQuestionnaireRemovalPolicy(workflow, "members");
  assert.deepEqual(policy.preserveValues({ passport: { family_name: "Saved" } }, { relationship: "parent", passport: { family_name: "" } }, true), { relationship: "parent", passport: { family_name: "Saved" } });
});

test("workflow completion validates the remaining questions using the saved roster", () => {
  const workflow = { metadata: { workflowPage: "profile" }, questions: [field("applicants", { type: "repeater", metadata: { fields: [field("date_of_birth", { type: "dateParts", required: true })] } })] };
  const values = getQuestionnairePageSavedValues({ profiles: [{ birth_day: "01", birth_month: "May", birth_year: "1990" }] }, workflow);
  assert.deepEqual(getQuestionnairePageValidationIssues(workflow, values), []);
});

test("removed language questions never create special-layout completion errors", () => {
  const question = field("applicants", { type: "repeater", metadata: { fields: [field("languages", { type: "repeater", metadata: { fields: [field("language")] } })] } });
  const languages = { questions: [], metadata: { answerLayout: "applicantLanguages", removedQuestions: [question] } };
  assert.deepEqual(getQuestionnairePageValidationIssues(languages, { applicants: [{ _languageEligibility: "unknown", languages: [] }] }), []);
});
