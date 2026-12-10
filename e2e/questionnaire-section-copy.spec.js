// "Copy section to dependents", end to end (localStorage mode only, see AGENTS.md §4).
//
// The fixture is produced by the admin portal's own functions
// (ply-legal-admin-portal/scripts/export-section-copy-fixture.mjs):
// a Main Applicant "Education" section with a required choice, a conditional text answer and a
// repeating list, copied to Spouse/Partner and Children with copySectionToDependents.
import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import {
  appScopedKey,
  readScopedDraft,
  seedIntakeApplication,
  stubExternalQuestionnaireApis,
  watchForClientCrashes,
} from "./support/questionnaireHarness";

const definition = JSON.parse(fs.readFileSync(path.resolve("e2e/fixtures/section-copy-482.json"), "utf8"));
const APP_ID = "e2e-section-copy";
const OVERRIDE_KEY = "ply:questionnaireDefinitionOverride";
const SHOTS = path.resolve("test-results/section-copy");

const MAIN = { id: "main-1", relationship: "main_applicant", given_names: "Alex", family_name: "Main", gender: "Male" };
const SPOUSE = { id: "spouse-1", relationship: "spouse", given_names: "Sam", family_name: "Main", gender: "Female" };
const CHILD_ONE = { id: "child-1", relationship: "child", given_names: "Casey", family_name: "Main", gender: "Other" };
const CHILD_TWO = { id: "child-2", relationship: "child", given_names: "Robin", family_name: "Main", gender: "Other" };

const base = `/applications/482/${APP_ID}/intake`;
const pageByRole = (role) => definition.pages.find((page) => page.metadata?.profileRole === role);
const MAIN_PAGE = pageByRole("main_applicant");
const SPOUSE_PAGE = pageByRole("spouse");
const CHILD_PAGE = pageByRole("child");
const institutionKey = (page) => page.questions.find((question) => question.label === "Institution name").answerKey;
const MAIN_INSTITUTION = institutionKey(MAIN_PAGE);
const SPOUSE_INSTITUTION = institutionKey(SPOUSE_PAGE);
const CHILD_INSTITUTION = institutionKey(CHILD_PAGE);

function concreteUrl(page, profileId) {
  const slug = page.route.split("/").pop();
  if (page.metadata?.profileRole === "child") return `${base}/children/${profileId}/${slug}`;
  const group = page.metadata?.profileRole === "spouse" ? "spouse-partner" : "main-applicant";
  return `${base}/${group}/${slug}?profileId=${profileId}`;
}

async function seed(page) {
  await stubExternalQuestionnaireApis(page);
  await seedIntakeApplication(page, {
    appId: APP_ID,
    reference: "E2E-SECTION-COPY",
    draft: {
      visaContext: "482",
      profiles: [MAIN, SPOUSE, CHILD_ONE, CHILD_TWO],
      profiles_data: { "spouse-1": { details: { family_name: "Spouse answer that must be kept" } } },
    },
  });
  await page.evaluate(
    ({ key, json }) => localStorage.setItem(key, json),
    { key: OVERRIDE_KEY, json: JSON.stringify(definition) },
  );
}

const card = (page) => page.getByTestId("dynamic-questionnaire-page");

async function answerSection(page, institution) {
  const section = card(page);
  await expect(section).toBeVisible({ timeout: 60_000 });
  await section.getByRole("radio", { name: "Yes" }).check({ force: true });
  await section.getByLabel(/Institution name/).fill(institution);
  await expect(section.getByText("Qualification history", { exact: true })).toBeVisible();
  await expect(section.getByRole("button", { name: /Add qualification/ })).toBeVisible();
  await page.getByTestId("button-next").click();
}

test.describe("copy section to dependents @section-copy", () => {
  test.beforeAll(() => fs.mkdirSync(SHOTS, { recursive: true }));

  test("the copied section renders for the spouse and separately for every child", async ({ page }) => {
    const crashWatcher = watchForClientCrashes(page);
    await seed(page);

    await page.goto(concreteUrl(SPOUSE_PAGE, "spouse-1"));
    await expect(card(page).getByText("Education", { exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(card(page).getByText("Education history", { exact: true })).toBeVisible();
    await expect(card(page).getByRole("radio", { name: "Yes" })).toBeVisible();
    await expect(card(page).getByLabel(/Institution name/)).toHaveCount(0, { timeout: 2_000 });
    await card(page).getByRole("radio", { name: "Yes" }).check({ force: true });
    await expect(card(page).getByLabel(/Institution name/)).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS, "spouse-section.png") });

    await page.goto(concreteUrl(CHILD_PAGE, "child-1"));
    await expect(card(page).getByText("Education", { exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(card(page).getByLabel(/Institution name/)).toHaveCount(0, { timeout: 2_000 });
    await page.screenshot({ path: path.join(SHOTS, "child-one-section.png") });

    await page.goto(concreteUrl(CHILD_PAGE, "child-2"));
    await expect(card(page).getByText("Education", { exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(card(page).getByLabel(/Institution name/)).toHaveCount(0, { timeout: 2_000 });

    // The sidebar lists one group per included person; the visited child's group expands with the
    // copied section, and the section is independent for every child.
    const sidebar = page.getByTestId("definition-navigation");
    await expect(sidebar.getByTestId("definition-nav-group")).toHaveCount(4);
    await expect(sidebar.getByTestId("definition-nav-group").filter({ hasText: "Spouse/Partner" })).toHaveCount(1);
    await expect(sidebar.getByTestId("definition-nav-step").filter({ hasText: "Education" })).toHaveCount(1);
    crashWatcher.assertClean();
  });

  test("answers are stored separately for the main applicant and each dependent", async ({ page }) => {
    const crashWatcher = watchForClientCrashes(page);
    await seed(page);

    await page.goto(concreteUrl(MAIN_PAGE, "main-1"));
    await answerSection(page, "Main University");

    await page.goto(concreteUrl(SPOUSE_PAGE, "spouse-1"));
    await answerSection(page, "Spouse University");

    await page.goto(concreteUrl(CHILD_PAGE, "child-1"));
    await answerSection(page, "Child One School");

    await page.goto(concreteUrl(CHILD_PAGE, "child-2"));
    await answerSection(page, "Child Two School");

    const draft = await readScopedDraft(page, APP_ID);
    const mainData = draft.profiles_data["main-1"][MAIN_PAGE.sectionKey];
    const spouseData = draft.profiles_data["spouse-1"][SPOUSE_PAGE.sectionKey];
    const childOneData = draft.profiles_data["child-1"][CHILD_PAGE.sectionKey];
    const childTwoData = draft.profiles_data["child-2"][CHILD_PAGE.sectionKey];

    expect(mainData).toMatchObject({ [MAIN_INSTITUTION]: "Main University" });
    expect(spouseData).toMatchObject({ [SPOUSE_INSTITUTION]: "Spouse University" });
    expect(childOneData).toMatchObject({ [CHILD_INSTITUTION]: "Child One School" });
    expect(childTwoData).toMatchObject({ [CHILD_INSTITUTION]: "Child Two School" });
    // Each copy stores its answers under its own section-scoped keys.
    expect(new Set([MAIN_INSTITUTION, SPOUSE_INSTITUTION, CHILD_INSTITUTION]).size).toBe(3);

    // Existing saved answers elsewhere on the dependent profile are untouched.
    expect(draft.profiles_data["spouse-1"].details.family_name).toBe("Spouse answer that must be kept");
    crashWatcher.assertClean();
  });

  test("saved dependent answers survive a reload", async ({ page }) => {
    await seed(page);
    await page.goto(concreteUrl(SPOUSE_PAGE, "spouse-1"));
    await answerSection(page, "Spouse University");

    await page.reload();
    await expect(card(page).getByText("Education", { exact: true })).toBeVisible({ timeout: 60_000 });
    await expect(card(page).getByRole("radio", { name: "Yes" })).toBeChecked();
    await expect(card(page).getByLabel(/Institution name/)).toHaveValue("Spouse University");

    const draft = await readScopedDraft(page, APP_ID);
    expect(draft.profiles_data["spouse-1"][SPOUSE_PAGE.sectionKey]).toMatchObject({ [SPOUSE_INSTITUTION]: "Spouse University" });
    expect(draft.profiles_data["main-1"]?.[MAIN_PAGE.sectionKey]).toBeUndefined();
    expect(appScopedKey(APP_ID, "completion")).toBeTruthy();
  });
});
