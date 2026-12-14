import test from "node:test";
import assert from "node:assert/strict";
import { formatQuestionnaireColumnValue } from "../columnFormat.js";

test("fullName joins given names and family name, skipping blanks", () => {
  const column = { key: "family_name", format: "fullName" };
  assert.equal(formatQuestionnaireColumnValue({ given_names: "Jane", family_name: "Citizen" }, column), "Jane Citizen");
  assert.equal(formatQuestionnaireColumnValue({ given_names: "", family_name: "Citizen" }, column), "Citizen");
  assert.equal(formatQuestionnaireColumnValue({}, column), "");
});

test("existing date formats are unchanged", () => {
  const row = { birth_day: "01", birth_month: "March", birth_year: "1990" };
  assert.equal(formatQuestionnaireColumnValue(row, { key: "birth_day", format: "groupedDate" }), "01 March 1990");
  assert.equal(formatQuestionnaireColumnValue(row, { key: "birth_day", format: "yearFromDateParts" }), "1990");
});

test("fullName falls back to the older single name answer", () => {
  assert.equal(formatQuestionnaireColumnValue({ name: "Old Entry" }, { key: "family_name", format: "fullName" }), "Old Entry");
});

test("monthDayYear writes the date with the month name, whether the month is a number or a name", () => {
  const column = { key: "birth_day", format: "monthDayYear" };
  assert.equal(formatQuestionnaireColumnValue({ birth_day: "5", birth_month: "3", birth_year: "1990" }, column), "March 5, 1990");
  assert.equal(formatQuestionnaireColumnValue({ birth_day: "05", birth_month: "March", birth_year: "1990" }, column), "March 05, 1990");
  assert.equal(formatQuestionnaireColumnValue({ dob: "1 Jan 1990" }, column), "1 Jan 1990");
  assert.equal(formatQuestionnaireColumnValue({}, column), "");
});
