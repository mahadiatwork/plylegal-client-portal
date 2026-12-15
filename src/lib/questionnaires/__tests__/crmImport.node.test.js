import test from "node:test";
import assert from "node:assert/strict";
import { buildCrmImportValues, isSpouseDependent } from "../crmImport.js";

test("spouse, partner and de facto records are recognised", () => {
  assert.equal(isSpouseDependent({ relationship: "Spouse" }), true);
  assert.equal(isSpouseDependent({ Relationship_to_Applicant: "De Facto Partner" }), true);
  assert.equal(isSpouseDependent({ relationship: "Child" }), false);
});

test("imports only filled values and normalises gender and day/month", () => {
  const values = buildCrmImportValues("spouseDependent", [
    { relationship: "Child", given_names: "Kid" },
    { relationship: "Spouse", First_Name: "Jane", Last_Name: "Citizen", Gender: "F", birth_day: "05", birth_month: "03", birth_year: "1990", countryOfBirth: "Fiji" },
  ]);
  assert.deepEqual(values, {
    family_name: "Citizen", given_names: "Jane", gender: "Female",
    birth_day: "5", birth_month: "3", birth_year: "1990", country_of_birth: "Fiji",
  });
});

test("returns null without a spouse record or for an unknown source", () => {
  assert.equal(buildCrmImportValues("spouseDependent", [{ relationship: "Child" }]), null);
  assert.equal(buildCrmImportValues("other", [{ relationship: "Spouse" }]), null);
  assert.equal(buildCrmImportValues("spouseDependent", undefined), null);
});
