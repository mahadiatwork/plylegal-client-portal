import assert from "node:assert/strict";
import test from "node:test";
import { SUPPORTED_QUESTION_OPTIONS_SOURCES } from "../validation.js";

// Keep in step with QUESTIONNAIRE_OPTION_SOURCES in the admin portal (src/lib/questionnaireDefinitions.js).
const ADMIN_OPTION_SOURCES = [
  "applicants", "applicantIds", "countries", "daysOfMonth", "months", "rollingYears", "commonLanguages",
  "qualificationTypes", "englishTestTypes", "skillsAssessmentTypes", "skillsAssessmentOutcomes", "profileRoles",
  "passports", "savedAddresses", "countryCodes", "sponsorNames", "sponsoredPeople",
];

test("the client accepts every answer-list source the admin builder can save", () => {
  for (const source of ADMIN_OPTION_SOURCES) {
    assert.ok(SUPPORTED_QUESTION_OPTIONS_SOURCES.has(source), `${source} must be supported`);
  }
});
