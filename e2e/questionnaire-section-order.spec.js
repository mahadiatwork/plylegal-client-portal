// Requires the sibling admin repo: fixtures exercise its real reorder/save/reload functions.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { test, expect } from "@playwright/test";
import { completeVisibleQuestionnairePage, readScopedDraft, seedIntakeApplication, stubExternalQuestionnaireApis } from "./support/questionnaireHarness";

const exportScript = path.resolve("../ply-legal-admin-portal/scripts/export-section-order-fixtures.mjs");
const fixtureDirectory = path.resolve("test-results/section-order-fixtures");
test.skip(!fs.existsSync(exportScript), "Cross-portal ordering proof requires the sibling admin repository");
test.beforeAll(() => {
  if (fs.existsSync(exportScript)) execFileSync(process.execPath, [exportScript, fixtureDirectory], { stdio: "pipe" });
});

const APP_ID = "e2e-section-order";
const savedDetails = { given_names: "Previously saved", family_name: "Keep this answer", country_of_birth: "Canada" };
const sidebar = (page) => page.getByRole("navigation", { name: "Questionnaire Sections", exact: true });
async function seed(page, slug) {
  await stubExternalQuestionnaireApis(page);
  await seedIntakeApplication(page, { appId: APP_ID, reference: "E2E-ORDER", slug, draft: {
    visaContext: ["482", "186"].includes(slug) ? slug : undefined,
    profiles: [
      { id: "main-1", relationship: "main_applicant", given_names: "Alex", family_name: "Main", gender: "Male" },
      { id: "child-1", relationship: "child", given_names: "Casey", family_name: "Main", gender: "Female" },
    ],
    profiles_data: { "main-1": { details: savedDetails }, "child-1": { custody: { under_18: false } } },
    non_migrating_members: [{ id: "member-1", relationship: "Brother", passport: { given_names: "Morgan", family_name: "Main" }, requires_health_examination: false }],
  } });
  await page.evaluate((json) => localStorage.setItem("ply:questionnaireDefinitionOverride", json), fs.readFileSync(path.join(fixtureDirectory, `${slug}.json`), "utf8"));
}

async function stepLabels(page) {
  return sidebar(page).locator("button").evaluateAll((buttons) => buttons.map((button) => button.querySelector("span.flex-1.truncate")?.textContent?.trim()).filter(Boolean));
}

for (const slug of ["482", "186", "820", "866"]) {
  test(`${slug}: saved builder order controls the sidebar, Continue, Next, Previous and refresh`, async ({ page }) => {
    await seed(page, slug);
    await page.goto(`/applications/${slug}/${APP_ID}/intake/profile`);
    await page.getByTestId("button-continue").click();
    await expect(page).toHaveURL(/\/main-applicant\/other\?.*profileId=main-1/, { timeout: 60_000 });
    await expect(page.getByTestId("button-next").first()).toBeVisible({ timeout: 60_000 });
    await expect.poll(() => stepLabels(page)).toContain("Other Names");
    const before = await stepLabels(page);
    expect(before.indexOf("Other Names")).toBeLessThan(before.indexOf("Details"));
    await completeVisibleQuestionnairePage(page, "low");
    await page.getByTestId("button-next").first().click();
    await expect(page).toHaveURL(/\/main-applicant\/details\?/, { timeout: 60_000 });
    await page.getByTestId("button-previous").first().click();
    await expect(page).toHaveURL(/\/main-applicant\/other\?/, { timeout: 60_000 });
    await page.reload();
    await expect(page.getByTestId("button-next").first()).toBeVisible({ timeout: 60_000 });
    await expect.poll(async () => {
      const labels = await stepLabels(page);
      return labels.indexOf("Other Names") >= 0 && labels.indexOf("Other Names") < labels.indexOf("Details");
    }).toBe(true);
    const saved = await readScopedDraft(page, APP_ID);
    expect(saved.profiles_data["main-1"].details).toMatchObject(savedDetails);
    await page.screenshot({ path: test.info().outputPath(`reordered-${slug}.png`), fullPage: true });
  });
}

for (const slug of ["482", "186"]) {
  test(`${slug}: child and family-member templates follow the same saved order`, async ({ page }) => {
    await seed(page, slug);
    await page.goto(`/applications/${slug}/${APP_ID}/intake/profile`);
    await page.getByTestId("button-continue").click();
    await expect(page).toHaveURL(/\/main-applicant\/other/);
    const child = sidebar(page).getByRole("button", { name: /Child\s*Casey Main/i });
    if (await child.getAttribute("data-state") !== "open") await child.click();
    await expect(child.locator("..").getByRole("button").nth(1)).toContainText("Custody");
    await sidebar(page).getByRole("button", { name: /Custody/ }).click();
    await expect(page).toHaveURL(/\/children\/child-1\/custody/);
    await completeVisibleQuestionnairePage(page, "low");
    await page.getByTestId("button-next").first().click();
    await expect(page).toHaveURL(/\/children\/child-1\/details/, { timeout: 60_000 });
    await page.getByTestId("button-previous").first().click();
    await expect(page).toHaveURL(/\/children\/child-1\/custody/);

    // Use a direct URL after the draft has loaded (legacy child/member guards need the roster).
    await page.goto(`/applications/${slug}/${APP_ID}/intake/non-migrating/member-1/health`);
    await expect(page.getByTestId("button-next").first()).toBeVisible({ timeout: 60_000 });
    await completeVisibleQuestionnairePage(page, "low");
    await page.getByTestId("button-next").first().click();
    await expect(page).toHaveURL(new RegExp(`/applications/${slug}/${APP_ID}/intake/non-migrating/member-1/details`), { timeout: 60_000 });
    await page.getByTestId("button-previous").first().click();
    await expect(page).toHaveURL(new RegExp(`/applications/${slug}/${APP_ID}/intake/non-migrating/member-1/health`));

    await page.goto(`/applications/${slug}/${APP_ID}/intake/non-migrating/member-1/citizenship`);
    await expect(page.getByTestId("button-next").first()).toBeVisible({ timeout: 60_000 });
    await completeVisibleQuestionnairePage(page, "low");
    await page.getByTestId("button-next").first().click();
    await expect(page).toHaveURL(new RegExp(`/applications/${slug}/${APP_ID}/intake/main-applicant/employment`), { timeout: 60_000 });
  });
}
