import test from "node:test";
import assert from "node:assert/strict";
import { getQuestionnairePassportOptions } from "../passportOptions.js";

test("linked passport choices come from the main applicant's passports and are labelled like the old pages", () => {
  const passports = [{ document_number: "N123", name: "Jo Citizen" }, { document_number: "N999" }, {}];
  const labels = (draft) => getQuestionnairePassportOptions(draft).map((option) => option.label);
  const expected = ["N123 - Jo Citizen", "N999 - Unnamed", "Passport 3"];
  assert.deepEqual(labels({ profiles: [{ id: "p1", relationship: "main_applicant" }], profiles_data: { p1: { identity: { passports } } } }), expected);
  assert.deepEqual(labels({ protection_identity: { passports } }), expected);
  assert.deepEqual(labels({ mainApplicant: { identity: { passports } } }), expected);
  assert.deepEqual(labels({}), []);
  assert.equal(getQuestionnairePassportOptions({ protection_identity: { passports } })[0].value, "N123 - Jo Citizen");
});

test("phone country codes are offered under the same label they are stored with", async () => {
  const { getQuestionnaireCountryCodeOptions } = await import("../countryCodeOptions.js");
  const options = getQuestionnaireCountryCodeOptions();
  assert.ok(options.length > 100);
  assert.deepEqual(options[0], { value: options[0].label, label: options[0].label });
  assert.ok(options.some((option) => /^Australia/.test(option.label)));
});
