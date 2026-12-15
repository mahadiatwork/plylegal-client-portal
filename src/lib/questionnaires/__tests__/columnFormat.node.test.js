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

test("visaDecisionDate shows the cancellation date, else the decision date, else the date granted", () => {
  const column = { key: "decision_date", format: "visaDecisionDate" };
  const granted = { date_granted_day: "5", date_granted_month: "3", date_granted_year: "2020" };
  assert.equal(formatQuestionnaireColumnValue(granted, column), "5 Mar 2020");
  assert.equal(formatQuestionnaireColumnValue({ ...granted, decision_date_day: "9", decision_date_month: "12", decision_date_year: "2021" }, column), "9 Dec 2021");
  assert.equal(formatQuestionnaireColumnValue({ ...granted, visa_cancelled: "yes", cancellation_decision_date_day: "1", cancellation_decision_date_month: "6", cancellation_decision_date_year: "2022" }, column), "1 Jun 2022");
  assert.equal(formatQuestionnaireColumnValue({ visa_cancelled: "no" }, column), "-");
  assert.equal(formatQuestionnaireColumnValue({ linked_passport: "" }, { key: "linked_passport", format: "dashIfEmpty" }), "-");
  assert.equal(formatQuestionnaireColumnValue({ linked_passport: "P1 - Jo" }, { key: "linked_passport", format: "dashIfEmpty" }), "P1 - Jo");
});

test("short dates, ongoing end dates and one-line addresses match the old address tables", () => {
  assert.equal(formatQuestionnaireColumnValue({ date_from_day: "5", date_from_month: "3", date_from_year: "2020" }, { key: "date_from_day", format: "shortDate" }), "5 Mar 2020");
  assert.equal(formatQuestionnaireColumnValue({ date_from_day: "05", date_from_month: "March", date_from_year: "2020" }, { key: "date_from_day", format: "shortDate" }), "05 Mar 2020");
  assert.equal(formatQuestionnaireColumnValue({}, { key: "date_to_day", format: "shortDateOrOngoing" }), "Ongoing");
  assert.equal(formatQuestionnaireColumnValue({}, { key: "date_from_day", format: "shortDate" }), "-");
  assert.equal(formatQuestionnaireColumnValue({ address_line1: "1 Main St", address_line2: "", suburb: "Town", state: "NSW", postcode: "2000", country: "Australia" }, { key: "address_line1", format: "addressLine" }), "1 Main St, Town, NSW, 2000, Australia");
  assert.equal(formatQuestionnaireColumnValue({ address1: "2 Side Rd", suburb: "Ville" }, { key: "address1", format: "addressLine" }), "2 Side Rd, Ville");
});

test("row numbers and true/false answers show as the old language table did", () => {
  assert.equal(formatQuestionnaireColumnValue({}, { key: "preference_order", format: "rowNumber" }, { rowIndex: 2 }), 3);
  assert.equal(formatQuestionnaireColumnValue({ speak: true }, { key: "speak", format: "yesNoBoolean" }), "Yes");
  assert.equal(formatQuestionnaireColumnValue({ speak: false }, { key: "speak", format: "yesNoBoolean" }), "No");
  assert.equal(formatQuestionnaireColumnValue({}, { key: "read", format: "yesNoBoolean" }), "No");
});

test("travel route and slash dates match the old Future Travel table", () => {
  const row = { departure_city: "Dhaka", departure_country: "Bangladesh", arrival_city: "Sydney", arrival_country: "Australia", departure_date_day: "5", departure_date_month: "3", departure_date_year: "2027" };
  assert.equal(formatQuestionnaireColumnValue(row, { key: "departure_country", format: "travelRoute" }), "Dhaka, Bangladesh → Sydney, Australia");
  assert.equal(formatQuestionnaireColumnValue({ arrival_country: "Australia" }, { key: "departure_country", format: "travelRoute" }), "Australia");
  assert.equal(formatQuestionnaireColumnValue({}, { key: "departure_country", format: "travelRoute" }), "-");
  assert.equal(formatQuestionnaireColumnValue(row, { key: "departure_date_day", format: "slashDate" }), "5/3/2027");
  assert.equal(formatQuestionnaireColumnValue({ departure_date_year: "2027" }, { key: "departure_date_day", format: "slashDate" }), "?/?/2027");
  assert.equal(formatQuestionnaireColumnValue({}, { key: "departure_date_day", format: "slashDate" }), "-");
});

test("applicant date of birth is looked up from the applicant list", () => {
  const optionSources = { applicants: [{ value: "Ann Lee", label: "Ann Lee", dob: "5 March 1990" }] };
  assert.equal(formatQuestionnaireColumnValue({ applicant_name: "Ann Lee" }, { key: "applicant_name", format: "applicantDob" }, { optionSources }), "5 March 1990");
  assert.equal(formatQuestionnaireColumnValue({ applicant_name: "Someone Else" }, { key: "applicant_name", format: "applicantDob" }, { optionSources }), "");
});

test("monthDayYearOrOngoing shows the date or Ongoing, relationshipPair joins both relationships", () => {
  const column = { key: "relationship_ceased_day", format: "monthDayYearOrOngoing" };
  assert.equal(formatQuestionnaireColumnValue({ relationship_ceased_day: "5", relationship_ceased_month: "March", relationship_ceased_year: "2019" }, column), "March 5, 2019");
  assert.equal(formatQuestionnaireColumnValue({ relationship_ceased_day: "5", relationship_ceased_month: "3", relationship_ceased_year: "2019" }, column), "March 5, 2019");
  assert.equal(formatQuestionnaireColumnValue({}, column), "Ongoing");
  const pair = { key: "relationship_to_main_applicant", format: "relationshipPair" };
  assert.equal(formatQuestionnaireColumnValue({ relationship_to_main_applicant: "Friend", relationship_to_spouse: "Cousin" }, pair), "Friend / Cousin");
  assert.equal(formatQuestionnaireColumnValue({ relationship_to_main_applicant: "Friend" }, pair), "Friend");
});
