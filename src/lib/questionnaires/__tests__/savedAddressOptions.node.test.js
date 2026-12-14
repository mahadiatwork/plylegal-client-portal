import test from "node:test";
import assert from "node:assert/strict";
import { getQuestionnaireSavedAddressOptions, deriveQuestionnaireRowValues } from "../savedAddressOptions.js";

test("saved addresses are offered with Enter New Address first, from either visa type", () => {
  const protection = { protection_addresses: { main_applicant_addresses: [{ address_line1: "1 Main St", suburb: "Town", state: "NSW", postcode: "2000", country: "Australia" }] } };
  assert.deepEqual(getQuestionnaireSavedAddressOptions(protection), [
    { value: "none", label: "Enter New Address" },
    { value: "address_0", label: "1 Main St, Town, NSW 2000, Australia" },
  ]);
  const partner = { partner_addresses: { address_history: [{ address1: "2 Side Rd", address2: "Unit 4", suburb: "Ville", state: "VIC", postcode: "3000", country: "Australia" }, {}] } };
  const options = getQuestionnaireSavedAddressOptions(partner);
  assert.equal(options[1].label, "2 Side Rd, Unit 4, Ville, VIC 3000, Australia");
  assert.equal(options[2].label, "Address 2");
  assert.deepEqual(getQuestionnaireSavedAddressOptions({}), [{ value: "none", label: "Enter New Address" }]);
});

test("a saved future address row gets its one-line address and clears typed fields when a saved address is chosen", () => {
  const fields = [{ answerKey: "address_display", metadata: { deriveFrom: "addressDisplay" } }];
  const optionSources = { savedAddresses: [{ value: "none", label: "Enter New Address" }, { value: "address_0", label: "1 Main St, Town, NSW 2000, Australia" }] };
  const chosen = deriveQuestionnaireRowValues(fields, { selected_address: "address_0", address_line1: "typed", city: "x" }, optionSources);
  assert.equal(chosen.address_display, "1 Main St, Town, NSW 2000, Australia");
  assert.equal(chosen.address_line1, "");
  assert.equal(chosen.city, "");
  const typed = deriveQuestionnaireRowValues(fields, { selected_address: "none", address_line1: "9 New Rd", address_line2: "", city: "Burb", state: "QLD", postcode: "4000" }, optionSources);
  assert.equal(typed.address_display, "9 New Rd, Burb, QLD 4000");
  assert.deepEqual(deriveQuestionnaireRowValues([], { a: 1 }, optionSources), { a: 1 });
});
