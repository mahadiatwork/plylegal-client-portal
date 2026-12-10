import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { test, expect } from "@playwright/test";
import { readScopedDraft, seedIntakeApplication, stubExternalQuestionnaireApis, watchForClientCrashes } from "./support/questionnaireHarness";

const exportScript = path.resolve("../ply-legal-admin-portal/scripts/export-section-copy-regression-fixture.mjs");
const fixturePath = path.resolve("test-results/section-copy-regressions/definition.json");
test.skip(!fs.existsSync(exportScript), "Section-copy regression proof requires the sibling admin repository");
let definition;
test.beforeAll(() => {
  execFileSync(process.execPath, [exportScript, fixturePath], { stdio: "pipe" });
  definition = JSON.parse(fs.readFileSync(fixturePath, "utf8"));
});

const APP_ID = "e2e-section-copy-regressions";
const base = `/applications/482/${APP_ID}/intake`;
const MAIN = { id: "main-1", relationship: "main_applicant", given_names: "Alex", family_name: "Main", gender: "Male", birth_day: "1", birth_month: "2", birth_year: "1980" };
const SPOUSE = { id: "spouse-1", relationship: "spouse", given_names: "Sam", family_name: "Partner", gender: "Female", birth_day: "12", birth_month: "3", birth_year: "1985" };
const CHILD = { id: "child-1", relationship: "child", given_names: "Casey", family_name: "Child", gender: "Other", birth_day: "15", birth_month: "4", birth_year: "2015" };
const oldDetails = (city) => ({ country_of_birth: "Australia", city_of_birth: city, state_of_birth: "NSW", preferred_names: "Previously saved optional answer" });
const card = (page) => page.getByTestId("dynamic-questionnaire-page");

async function seed(page) {
  await stubExternalQuestionnaireApis(page);
  await seedIntakeApplication(page, { appId: APP_ID, reference: "E2E-COPY-REGRESSION", draft: {
    visaContext: "482", profiles: [MAIN, SPOUSE, CHILD],
    profiles_data: {
      "main-1": { details: oldDetails("Main city") },
      "spouse-1": { details: oldDetails("Spouse city"), identity: {
        has_passport: "yes", passports: [{ document_number: "SPOUSE-PASSPORT", name: "Sam Partner", nationality: "Australia", document_status: "Current" }],
      } },
      "child-1": { details: oldDetails("Child city") },
    },
  } });
  await page.evaluate((json) => localStorage.setItem("ply:questionnaireDefinitionOverride", json), JSON.stringify(definition));
}

test("replaced spouse and child Details retain answers and profile prefill after saving and reloading", async ({ page }) => {
  const crashes = watchForClientCrashes(page);
  await seed(page);
  for (const [profile, route, city] of [
    [SPOUSE, "spouse-partner/details?profileId=spouse-1", "Spouse city"],
    [CHILD, "children/child-1/details", "Child city"],
  ]) {
    await page.goto(`${base}/${route}`);
    await expect(card(page)).toBeVisible({ timeout: 60_000 });
    await expect(card(page).getByLabel("City or Town of Birth", { exact: false })).toHaveValue(city);
    await expect(card(page).getByLabel("Family Name", { exact: true })).toHaveValue(profile.family_name);
    await expect(card(page).locator('[id="birth_year"]')).toHaveText(profile.birth_year);
    await page.getByTestId("button-save").click();
    await expect.poll(async () => (await readScopedDraft(page, APP_ID)).profiles_data[profile.id].details.birth_year).toBe(profile.birth_year);
    await page.reload();
    await expect(card(page).getByLabel("City or Town of Birth", { exact: false })).toHaveValue(city);
    const saved = (await readScopedDraft(page, APP_ID)).profiles_data[profile.id];
    expect(saved.details).toMatchObject({ ...oldDetails(city), birth_year: profile.birth_year });
    expect(saved.temporary_work_spouse_details).toBeUndefined();
    expect(saved.temporary_work_child_details).toBeUndefined();
  }
  expect((await readScopedDraft(page, APP_ID)).profiles_data["main-1"].details).toEqual(oldDetails("Main city"));
  crashes.assertClean();
});

test("copying Identity replaces the built-in spouse section without adding a duplicate sidebar step", async ({ page }) => {
  await seed(page);
  await page.goto(`${base}/spouse-partner/identity?profileId=spouse-1`);
  await expect(card(page)).toHaveAttribute("data-questionnaire-page-id", "temporary-work-spouse-partner-identity", { timeout: 60_000 });
  await expect(card(page).getByRole("cell", { name: "SPOUSE-PASSPORT", exact: true })).toBeVisible();
  const spouseGroup = page.getByTestId("definition-nav-group").filter({ hasText: "Spouse/Partner" }).locator("..");
  await expect(spouseGroup.getByTestId("definition-nav-step").filter({ hasText: "Identity" })).toHaveCount(1);
  await page.getByTestId("button-save").click();
  await expect(page.getByTestId("button-save")).toBeEnabled();
  await expect.poll(async () => (await readScopedDraft(page, APP_ID)).profiles_data["spouse-1"].identity.passports[0].document_number).toBe("SPOUSE-PASSPORT");
  await page.reload();
  await expect(card(page).getByRole("cell", { name: "SPOUSE-PASSPORT", exact: true })).toBeVisible();
});

test("a copied date prefills from the dependent and rejects a partial date before saving a complete one", async ({ page }) => {
  await seed(page);
  const spousePage = definition.pages.find((item) => item.title === "Dates" && item.metadata.profileRole === "spouse");
  const fields = spousePage.questions[0].parts;
  const url = `${base}/spouse-partner/${spousePage.route.split("/").at(-1)}?profileId=spouse-1`;
  await page.goto(url);
  await expect(card(page)).toBeVisible({ timeout: 60_000 });
  await expect(card(page).locator(`[id="${fields.day}"]`)).toHaveText(SPOUSE.birth_day);
  await page.getByTestId("button-next").click();
  await expect(card(page).getByText("Enter a complete date or leave all date fields blank")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`spouse-partner/${spousePage.route.split("/").at(-1)}`));
  await card(page).locator(`[id="${fields.month}"]`).click();
  await page.getByRole("option", { name: "March", exact: true }).click();
  await card(page).locator(`[id="${fields.year}"]`).click();
  await page.getByRole("option", { name: "1985", exact: true }).click();
  await page.getByTestId("button-next").click();
  await expect.poll(async () => (await readScopedDraft(page, APP_ID)).profiles_data["spouse-1"][spousePage.sectionKey]?.[fields.year]).toBe("1985");
  await page.goto(url);
  await expect(card(page).locator(`[id="${fields.year}"]`)).toHaveText("1985");
  expect((await readScopedDraft(page, APP_ID)).profiles_data["main-1"][spousePage.sectionKey]).toBeUndefined();
});
