// The fixture is exported by the admin builder's actual deletion + save + reload functions.
import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { appScopedKey, seedIntakeApplication, stubExternalQuestionnaireApis } from "./support/questionnaireHarness";

const definition = JSON.parse(fs.readFileSync(path.resolve("e2e/fixtures/question-removal-482.json"), "utf8"));
const APP_ID = "e2e-question-removal";
const base = `/applications/482/${APP_ID}/intake`;
const savedDetails = { family_name: "Main", given_names: "Original given names", country_of_birth: "Canada", birth_day: "09", birth_month: "March", birth_year: "1985" };
const savedSkills = { skills_assessment: "yes", skill_assessments: [{ occupation: "Saved occupation", reference_number: "KEEP-123" }] };
const savedCustody = { under_18: true, primary_custody: { has: true, details: "Saved court order" }, other_person_rights: { has: false, details: "Keep this too" }, travel_impediments: { has: false, details: "" } };

test.beforeEach(async ({ page }) => {
  await stubExternalQuestionnaireApis(page);
  await seedIntakeApplication(page, { appId: APP_ID, reference: "E2E-REMOVAL", draft: {
    visaContext: "482",
    profiles: [
      { id: "main-1", relationship: "main_applicant", given_names: "Alex", family_name: "Main", gender: "Male" },
      { id: "child-1", relationship: "child", given_names: "Casey", family_name: "Main", gender: "Female" },
    ],
    profiles_data: { "main-1": { details: savedDetails, skills: savedSkills }, "child-1": { custody: savedCustody } },
  } });
  await page.evaluate((value) => localStorage.setItem("ply:questionnaireDefinitionOverride", value), JSON.stringify(definition));
});

async function readSection(page, profileId, section) {
  return page.evaluate(({ key, profileId, section }) => JSON.parse(localStorage.getItem(key) || "{}").profiles_data?.[profileId]?.[section],
    { key: appScopedKey(APP_ID, "draft"), profileId, section });
}

test("deleted default required questions stay absent after refresh and do not block Continue", async ({ page }) => {
  await page.goto(`${base}/main-applicant/details?profileId=main-1`);
  const card = page.getByTestId("dynamic-questionnaire-page");
  await expect(card).toBeVisible({ timeout: 60_000 });
  await expect(card.getByLabel(/Family Name/)).toBeVisible();
  await expect(card.getByText(/Country of Birth|Given Names/)).toHaveCount(0);
  await page.reload();
  await expect(card).toBeVisible();
  await expect(card.getByText(/Country of Birth|Given Names/)).toHaveCount(0);
  await card.getByLabel(/City.*Birth/i).fill("Toronto");
  await page.getByTestId("button-next").first().click();
  await expect(page).toHaveURL(/main-applicant\/skills/);
  expect(await readSection(page, "main-1", "details")).toMatchObject({ ...savedDetails, city_of_birth: "Toronto" });
});

test("a page with all defaults removed stays empty and keeps previous answers", async ({ page }) => {
  await page.goto(`${base}/main-applicant/skills?profileId=main-1`);
  const card = page.getByTestId("dynamic-questionnaire-page");
  await expect(card).toBeVisible({ timeout: 60_000 });
  await expect(card.locator("input, textarea, [role=combobox], [role=radio]")).toHaveCount(0);
  await page.getByTestId("button-next").first().click();
  await expect(page).not.toHaveURL(/main-applicant\/skills/);
  expect(await readSection(page, "main-1", "skills")).toEqual(savedSkills);
});

test("removing all custody questions preserves the nested stored answers", async ({ page }) => {
  await page.goto(`${base}/children/child-1/custody?profileId=child-1`);
  await expect(page.getByTestId("dynamic-questionnaire-page")).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("button-next").first().click();
  await expect(page).not.toHaveURL(/child-1\/custody/);
  expect(await readSection(page, "child-1", "custody")).toEqual(savedCustody);
});

for (const slug of ["186", "820", "866"]) {
  test(`legacy ${slug}: deleted required defaults disappear and remaining questions still save`, async ({ page }) => {
    const managed = JSON.parse(fs.readFileSync(path.resolve(`e2e/fixtures/question-removal-${slug}.json`), "utf8"));
    await seedIntakeApplication(page, { appId: APP_ID, slug, reference: `E2E-REMOVAL-${slug}`, draft: {
      profiles: [{ id: "main-1", relationship: "main_applicant", given_names: "Alex", family_name: "Main", gender: "Male" }],
      profiles_data: { "main-1": { details: savedDetails } },
    } });
    await page.evaluate((value) => localStorage.setItem("ply:questionnaireDefinitionOverride", value), JSON.stringify(managed));
    await page.goto(`/applications/${slug}/${APP_ID}/intake/main-applicant/details?profileId=main-1`);
    await expect(page.getByTestId("input-city-of-birth")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("dynamic-questionnaire-page")).toHaveCount(0);
    await expect(page.getByLabel(/Country of Birth/i)).toHaveCount(0);
    await page.reload();
    await expect(page.getByLabel(/Country of Birth/i)).toHaveCount(0);
    if (slug === "186") await page.screenshot({ path: test.info().outputPath("remaining-fields.png"), fullPage: true });
    await page.getByTestId("input-city-of-birth").fill("Toronto");
    await page.getByTestId("button-next").first().click();
    await expect(page).not.toHaveURL(/main-applicant\/details/);
    const saved = await readSection(page, "main-1", "details");
    expect(saved.city_of_birth).toBe("Toronto");
    for (const key of ["given_names", "country_of_birth", "birth_day", "birth_month", "birth_year"]) expect(saved[key]).toEqual(savedDetails[key]);
  });
}

async function seedWorkflowRemoval(page, draft = {}) {
  const managed = JSON.parse(fs.readFileSync(path.resolve("e2e/fixtures/question-removal-workflows-186.json"), "utf8"));
  await seedIntakeApplication(page, { appId: APP_ID, slug: "186", reference: "E2E-WORKFLOW-REMOVAL", draft });
  await page.evaluate((value) => localStorage.setItem("ply:questionnaireDefinitionOverride", value), JSON.stringify(managed));
}

test("a removed required popup field is hidden and its previous answer survives row editing", async ({ page }) => {
  const row = { authority: "Saved authority", title: "Saved title", licence_number: "KEEP-LICENCE", country: "Canada", issue_date_day: "09", issue_date_month: "March", issue_date_year: "2000" };
  await seedWorkflowRemoval(page, {
    profiles: [{ id: "main-1", relationship: "main_applicant", given_names: "Alex", family_name: "Main" }],
    profiles_data: { "main-1": { skills: { has_occupational_registration: "yes", registrations: [row] } } },
  });
  await page.goto(`/applications/186/${APP_ID}/intake/main-applicant/skills?profileId=main-1`);
  await page.getByTestId("button-edit-0").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByTestId("input-authority")).toBeVisible();
  await expect(dialog.getByTestId("input-licence-number")).toHaveCount(0);
  await expect(dialog.getByTestId("select-country")).toHaveCount(0);
  await dialog.getByTestId("input-title").fill("Updated title");
  await dialog.getByTestId("button-ok").click();
  await expect(dialog).toHaveCount(0);
  await page.getByTestId("button-next").first().click();
  await expect(page).not.toHaveURL(/main-applicant\/skills/);
  const saved = await readSection(page, "main-1", "skills");
  expect(saved.registrations).toEqual([{ ...row, title: "Updated title" }]);
});

test("removed workflow questions do not block Getting Started or Included Applicants", async ({ page }) => {
  await seedWorkflowRemoval(page);
  await page.goto(`/applications/186/${APP_ID}/intake/start`);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await page.getByTestId("button-begin").click();
  await expect(page).toHaveURL(/intake\/profile/, { timeout: 60_000 });
  await expect(page.getByTestId("button-add-profile")).toHaveCount(0);
  await page.getByTestId("button-continue").click();
  await expect(page).not.toHaveURL(/intake\/profile/);
});

for (const route of ["main-applicant/employment", "all-applicants/languages", "all-applicants/addresses"]) {
  test(`protection ${route}: removed questions cannot block manual history or language validation`, async ({ page }) => {
    const managed = JSON.parse(fs.readFileSync(path.resolve("e2e/fixtures/question-removal-protection-special.json"), "utf8"));
    await seedIntakeApplication(page, { appId: APP_ID, slug: "866", reference: "E2E-PROTECTION-REMOVAL", draft: {
      profiles: [{ id: "main-1", relationship: "main_applicant", given_names: "Alex", family_name: "Main" }],
    } });
    await page.evaluate((value) => localStorage.setItem("ply:questionnaireDefinitionOverride", value), JSON.stringify(managed));
    await page.goto(`/applications/866/${APP_ID}/intake/${route}?profileId=main-1`);
    const next = page.getByTestId("button-next").first();
    await expect(next).toBeVisible({ timeout: 60_000 });
    await expect(next).toBeEnabled();
    await next.click();
    await expect(page).not.toHaveURL(new RegExp(`intake/${route}\\?`), { timeout: 60_000 });
  });
}

test("removing every Other Family question leaves a usable empty section", async ({ page }) => {
  await seedWorkflowRemoval(page, { temporary_work_non_migrating: { has_other_family: "yes" }, non_migrating_members: [{ id: "member-1", relationship: "parent", passport: { given_names: "Saved", family_name: "Parent" } }] });
  await page.goto(`/applications/186/${APP_ID}/intake/non-migrating`);
  await expect(page.getByRole("radio")).toHaveCount(0);
  await expect(page.getByTestId("button-add-non-migrating")).toHaveCount(0);
  await page.getByTestId("button-next").first().click();
  await expect(page).not.toHaveURL(/intake\/non-migrating$/);
  const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), appScopedKey(APP_ID, "draft"));
  expect(saved.temporary_work_non_migrating).toEqual({ has_other_family: "yes" });
  expect(saved.non_migrating_members[0].passport.given_names).toBe("Saved");
});
