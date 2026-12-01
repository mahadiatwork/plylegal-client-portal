import { test, expect } from "@playwright/test";
import { readScopedDraft, seedIntakeApplication, stubExternalQuestionnaireApis, watchForClientCrashes } from "./support/questionnaireHarness.js";

// Regression: saved answers (including relationship and date of birth) must be visible on the
// FIRST render after a hard refresh / direct load, exactly as they are after in-app navigation.
// Run with QUESTIONNAIRE_DEFINITION_FIXTURE=e2e/fixtures/built-in-temporary-work-482.json to
// exercise the dynamic renderer; without it the same assertions cover the legacy pages.

const APP_ID = "e2e-refresh-load";
const main = { id: "refresh-main", relationship: "main_applicant", given_names: "Alex", family_name: "Applicant", gender: "Male", birth_day: "1", birth_month: "January", birth_year: "1990" };
const member = {
  id: "refresh-member",
  relationship: "parent",
  relationship_status: "Married",
  passport: { given_names: "Pat", family_name: "Parent", sex: "Female", dob_day: "7", dob_month: "March", dob_year: "1960" },
  place_of_birth: { town_city: "Lyon", state_province: "Rhone", country: "France" },
};

const draftFor = () => ({
  visaContext: "482",
  profiles: [main],
  profiles_data: {
    [main.id]: {
      details: {
        family_name: "Applicant", given_names: "Alex", gender: "Male",
        birth_day: "1", birth_month: "1", birth_year: "1990",
        marital_status: "Never Married", country_of_birth: "France", city_of_birth: "Saved City", state_of_birth: "Saved State",
        citizenship_of_passport_country: "yes", citizenship_other_than_birth: "no", citizenships: [],
      },
    },
  },
  non_migrating_members: [member],
});

const MEMBER_DETAILS = `/applications/482/${APP_ID}/intake/non-migrating/${member.id}/details`;
const MAIN_DETAILS = `/applications/482/${APP_ID}/intake/main-applicant/details?profileId=${main.id}`;

// Legacy pages expose test ids; definition-rendered pages are addressed by label.
const cityField = (page) => page.getByTestId("input-city-of-birth").or(page.getByLabel(/City or Town of Birth/i));
const stateField = (page) => page.getByTestId("input-state-of-birth").or(page.getByLabel(/State or Province of Birth/i));
const givenNamesField = (page) => page.getByTestId("input-given-names").or(page.getByLabel(/Given Name/i));

async function expectMainDetailsPopulated(page) {
  await expect(cityField(page)).toHaveValue("Saved City");
  await expect(stateField(page)).toHaveValue("Saved State");
  await expect(givenNamesField(page)).toHaveValue("Alex");
  await expect(page.locator("main")).toContainText("1990");
}

async function expectMemberDetailsPopulated(page) {
  const main = page.locator("main");
  // Relationship, relationship status and the three date-of-birth selects are Radix comboboxes
  // in both renderers (order: relationship, status, day, month, year, country).
  const selects = main.getByRole("combobox");
  await expect(selects.nth(0)).toContainText("Parent");
  await expect(selects.nth(1)).toContainText("Married");
  await expect(selects.nth(2)).toContainText("7");
  await expect(selects.nth(3)).toContainText("March");
  await expect(selects.nth(4)).toContainText("1960");
  await expect(main.locator('input[name="place_of_birth_town"]')).toHaveValue("Lyon");
}

// 0 = instant local reads; 800 = a network-like delay so the form mounts before the draft arrives.
for (const latencyMs of [0, 800]) {
  test.describe(`draft load latency ${latencyMs}ms`, () => {
    test.beforeEach(async ({ page }) => {
      await stubExternalQuestionnaireApis(page);
      await page.route(/^https:\/\//, (route) => route.abort());
      await seedIntakeApplication(page, { appId: APP_ID, reference: "E2E-REFRESH", slug: "482", draft: draftFor() });
      await page.evaluate((ms) => localStorage.setItem("ply:e2e:latencyMs", String(ms)), latencyMs);
    });

    test("main applicant details: direct load / refresh shows saved answers without an edit", async ({ page }) => {
      const crashes = watchForClientCrashes(page);
      await page.goto(MAIN_DETAILS);
      await expectMainDetailsPopulated(page);
      await page.reload();
      await expectMainDetailsPopulated(page);
      crashes.assertClean();
    });

    test("non-migrating member details: direct load / refresh shows relationship and date of birth", async ({ page }) => {
      await page.goto(MEMBER_DETAILS);
      await expectMemberDetailsPopulated(page);
      await page.reload();
      await expectMemberDetailsPopulated(page);
    });

    test("non-migrating member details: in-app navigation shows the same values", async ({ page }) => {
      await page.goto(MAIN_DETAILS);
      await expectMainDetailsPopulated(page);
      // Real in-app navigation through the sidebar (client-side router, store already hydrated).
      await page.getByRole("complementary").getByText("Pat Parent").first().click();
      await page.getByRole("complementary").getByText("Details", { exact: true }).last().click();
      await expect(page).toHaveURL(/non-migrating\/refresh-member\/details/);
      await expectMemberDetailsPopulated(page);
      // Saving must not overwrite the stored relationship / date of birth with blanks.
      await page.getByTestId("button-save").click();
      await expect(page.getByText("Draft saved").first()).toBeVisible({ timeout: 15_000 });
      const stored = (await readScopedDraft(page, APP_ID)).non_migrating_members[0];
      expect(stored).toMatchObject({ relationship: "parent", relationship_status: "Married" });
      expect(stored.passport).toMatchObject({ dob_day: "7", dob_month: "March", dob_year: "1960" });
    });

    test("non-migrating member details: refresh then save keeps relationship and date of birth", async ({ page }) => {
      await page.goto(MEMBER_DETAILS);
      await expectMemberDetailsPopulated(page);
      await page.reload();
      await expectMemberDetailsPopulated(page);
      await page.getByTestId("button-save").click();
      await expect(page.getByText("Draft saved").first()).toBeVisible({ timeout: 15_000 });
      const stored = (await readScopedDraft(page, APP_ID)).non_migrating_members[0];
      expect(stored).toMatchObject({ relationship: "parent", relationship_status: "Married" });
      expect(stored.passport).toMatchObject({ dob_day: "7", dob_month: "March", dob_year: "1960" });
    });

    test("save -> refresh -> reload round trip keeps stored keys and shows the saved values", async ({ page }) => {
      await page.goto(MAIN_DETAILS);
      await expectMainDetailsPopulated(page);
      await cityField(page).fill("Round Trip City");
      await page.getByTestId("button-save").click();
      await expect.poll(async () => (await readScopedDraft(page, APP_ID)).profiles_data[main.id].details.city_of_birth, { timeout: 15_000 }).toBe("Round Trip City");
      const stored = (await readScopedDraft(page, APP_ID)).profiles_data[main.id].details;
      expect(stored).toMatchObject({ given_names: "Alex", birth_year: "1990", state_of_birth: "Saved State" });
      await page.reload();
      await expect(cityField(page)).toHaveValue("Round Trip City");
      await expect(stateField(page)).toHaveValue("Saved State");
    });
  });
}
