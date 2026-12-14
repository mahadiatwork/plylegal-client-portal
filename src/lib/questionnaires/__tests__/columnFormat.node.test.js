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
