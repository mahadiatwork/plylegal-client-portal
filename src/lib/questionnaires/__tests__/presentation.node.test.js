import test from "node:test";
import assert from "node:assert/strict";
import { getQuestionnaireNameTokens, resolveQuestionnairePagePresentation } from "../presentation.js";

const draft = {
  profiles: [
    { id: "p1", relationship: "main_applicant", given_names: "Jane", family_name: "Citizen" },
    { id: "p2", relationship: "spouse", given_names: "Sam", family_name: "Citizen" },
    { id: "p3", relationship: "child", given_names: "Kim", family_name: "Citizen" },
  ],
};

const page = {
  id: "family",
  title: "Family",
  introBlocks: [
    { type: "paragraph", text: "Tell us about {mainApplicantName}'s family." },
    { type: "list", lead: "Include:", items: ["children of {mainApplicantName}", "children of {spouseName}"] },
  ],
  questions: [
    { id: "q1", type: "yesNo", label: "Does the Main Applicant ({mainApplicantName}) have any Children?" },
    { id: "q2", type: "heading", label: "About {spouseName}" },
    { id: "q3", type: "text", label: "Name of {profileName}" },
    {
      id: "q4",
      type: "repeater",
      label: "Members",
      metadata: { fields: [{ id: "f1", type: "select", label: "This person is {mainApplicantName}'s:" }] },
    },
  ],
};

test("name placeholders work in question labels, headings, repeater fields and page intro text", () => {
  const result = resolveQuestionnairePagePresentation(page, draft, { profileId: "p3" });
  assert.equal(result.questions[0].label, "Does the Main Applicant (Jane Citizen) have any Children?");
  assert.equal(result.questions[1].label, "About Sam Citizen");
  assert.equal(result.questions[2].label, "Name of Kim Citizen");
  assert.equal(result.questions[3].metadata.fields[0].label, "This person is Jane Citizen's:");
  assert.equal(result.introBlocks[0].text, "Tell us about Jane Citizen's family.");
  assert.equal(result.introBlocks[1].lead, "Include:");
  assert.deepEqual(result.introBlocks[1].items, ["children of Jane Citizen", "children of Sam Citizen"]);
});

test("without profiles the main applicant and spouse fall back to plain words", () => {
  const tokens = getQuestionnaireNameTokens({}, {});
  assert.equal(tokens.mainApplicantName, "Main Applicant");
  assert.equal(tokens.spouseName, "Spouse/Partner");
  const result = resolveQuestionnairePagePresentation(page, {}, {});
  assert.equal(result.questions[0].label, "Does the Main Applicant (Main Applicant) have any Children?");
});

test("a page without placeholders is returned unchanged", () => {
  const plain = { id: "x", title: "Plain", introBlocks: [{ type: "paragraph", text: "Hello" }], questions: [{ id: "a", type: "text", label: "Name" }] };
  assert.equal(resolveQuestionnairePagePresentation(plain, draft, {}), plain);
});

test("placeholders the portal does not know are left as written", () => {
  const unknown = { id: "x", title: "Plain", questions: [{ id: "a", type: "text", label: "Hello {somethingElse}" }] };
  assert.equal(resolveQuestionnairePagePresentation(unknown, draft, {}).questions[0].label, "Hello {somethingElse}");
});

test("questions marked as spouse-only are still hidden when there is no spouse, and the page title placeholders still work", () => {
  const noSpouse = { profiles: [{ id: "p1", relationship: "main_applicant", given_names: "Jane", family_name: "Citizen" }] };
  const spousePage = {
    id: "child",
    title: "Details - {profileName}",
    metadata: { originalTitle: "Details - {profileName}", titleTemplate: "Details - {profileName}" },
    questions: [
      { id: "r", type: "select", label: "This person is {spouseName}'s:", metadata: { requiresSpouse: true } },
      { id: "n", type: "text", label: "Name" },
    ],
  };
  const hidden = resolveQuestionnairePagePresentation(spousePage, noSpouse, {});
  assert.deepEqual(hidden.questions.map((question) => question.id), ["n"]);
  const shown = resolveQuestionnairePagePresentation(spousePage, draft, { profileId: "p3" });
  assert.equal(shown.title, "Details - Kim Citizen");
  assert.equal(shown.questions[0].label, "This person is Sam Citizen's:");
});

test("the main applicant's name also comes from the details section of applications without profiles", () => {
  const legacyDraft = { protection_main_applicant: { details: { given_names: "Ali", family_name: "Khan" } } };
  assert.equal(getQuestionnaireNameTokens(legacyDraft, {}).mainApplicantName, "Ali Khan");
  const partnerDraft = { mainApplicant: { details: { given_names: "Mia", family_name: "Lee" } } };
  assert.equal(getQuestionnaireNameTokens(partnerDraft, {}).mainApplicantName, "Mia Lee");
});

test("questions marked as under-18 only are shown just for a child known to be under 18", () => {
  const year = new Date().getFullYear();
  const make = (birth) => ({ profiles: [{ id: "c1", relationship: "child", ...birth }] });
  const page = { id: "id", title: "Identity", questions: [
    { id: "a", type: "text", label: "Always" },
    { id: "c", type: "yesNo", label: "Custody", metadata: { requiresUnder18: true } },
  ] };
  const ids = (draft) => resolveQuestionnairePagePresentation(page, draft, { profileId: "c1" }).questions.map((question) => question.id);
  assert.deepEqual(ids(make({ date_of_birth_day: "1", date_of_birth_month: "January", date_of_birth_year: String(year - 5) })), ["a", "c"]);
  assert.deepEqual(ids(make({ birth_day: "1", birth_month: "3", birth_year: String(year - 5) })), ["a", "c"]);
  assert.deepEqual(ids(make({ date_of_birth_day: "1", date_of_birth_month: "January", date_of_birth_year: String(year - 30) })), ["a"]);
  assert.deepEqual(ids(make({})), ["a"]);
  assert.deepEqual(resolveQuestionnairePagePresentation(page, make({}), {}).questions.map((question) => question.id), ["a"]);
});

test("sponsorName is the family sponsor's full name, then the first name saved earlier, then a plain fallback", () => {
  assert.equal(getQuestionnaireNameTokens({ familySponsor: { details: { given_names: "Jo", family_name: "Lee" } } }, {}).sponsorName, "Jo Lee");
  assert.equal(getQuestionnaireNameTokens({ partner_sponsor_details: { given_names: "Sam" } }, {}).sponsorName, "Sam");
  assert.equal(getQuestionnaireNameTokens({}, {}).sponsorName, "the sponsor");
});
