import { createHmac } from "node:crypto";
import { expect, test } from "@playwright/test";

/**
 * The admin builder previews the real Client Portal renderer inside an iframe. This spec stands
 * in for the admin page: it mints a short-lived preview token, embeds /preview/bootstrap, and
 * streams definitions over postMessage exactly as the builder does.
 */

const SECRET = process.env.PREVIEW_TOKEN_SECRET || "playwright-questionnaire-preview-secret";
const VISA_TYPE = "temporary-work";

function signPreviewToken({ route, profileId = null, parentOrigin, visaContext = "482", secret = SECRET }) {
  const payload = {
    purpose: "questionnaire-preview",
    sid: `e2e-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    visaType: VISA_TYPE,
    visaContext,
    route: route.split("?")[0],
    profileId,
    parentOrigin,
    exp: Math.floor(Date.now() / 1000) + 600,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${encoded}.${signature}`;
}

function pageDefinition({ id, route, title, order, metadata = {}, questions = [] }) {
  return {
    id,
    route,
    title,
    order,
    sectionKey: route.replace(/^\/intake\/[^/]+\//, ""),
    scope: metadata.profileRole ? "profile" : "shared",
    completionKey: route.replace(/^\/intake\//, ""),
    metadata,
    questions,
  };
}

function previewDefinition({ revision = 1, familyLabel = "Preview family name" } = {}) {
  return {
    id: "preview-e2e-482",
    visaType: VISA_TYPE,
    visaContexts: ["482"],
    visaContext: "482",
    schemaVersion: 1,
    revision,
    status: "draft",
    navigation: {
      mode: "definition",
      groups: ["main-applicant", "spouse-partner", "children", "all-applicants"],
    },
    pages: [
      pageDefinition({
        id: "main-details",
        route: "/intake/temporary-work/main-applicant/details",
        title: "Personal details",
        order: 10,
        metadata: { profileRole: "main_applicant" },
        questions: [
          { id: "q-family", answerKey: "family_name", label: familyLabel, type: "text", required: true },
          {
            id: "q-other",
            answerKey: "has_other_names",
            label: "Any other names?",
            type: "yesNo",
            required: true,
            options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }],
          },
          {
            id: "q-other-details",
            answerKey: "other_names_details",
            label: "Other name details",
            type: "text",
            required: true,
            visibleIf: [{ field: "has_other_names", op: "equals", value: "yes" }],
            clearWhenHidden: true,
          },
        ],
      }),
      pageDefinition({
        // Administrator-created section: no hand-written client page exists for this route.
        id: "custom-extra",
        route: "/intake/temporary-work/main-applicant/preview-extra",
        title: "Extra information",
        order: 15,
        metadata: { profileRole: "main_applicant" },
        questions: [
          { id: "q-extra", answerKey: "extra_note", label: "Extra note", type: "text" },
        ],
      }),
      pageDefinition({
        id: "spouse-details",
        route: "/intake/temporary-work/spouse-partner/details",
        title: "Spouse details",
        order: 20,
        metadata: { profileRole: "spouse" },
        questions: [
          { id: "q-spouse", answerKey: "spouse_notes", label: "Spouse notes", type: "text" },
        ],
      }),
      pageDefinition({
        id: "child-details",
        route: "/intake/temporary-work/children/child-profile/details",
        title: "Child details",
        order: 30,
        metadata: { profileRole: "child" },
        questions: [
          { id: "q-child", answerKey: "child_notes", label: "Child notes", type: "text" },
        ],
      }),
      pageDefinition({
        id: "health",
        route: "/intake/temporary-work/all-applicants/health",
        title: "Health",
        order: 40,
        questions: [
          {
            id: "q-condition",
            answerKey: "has_condition",
            label: "Any medical condition?",
            type: "yesNo",
            required: true,
            options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }],
          },
          {
            id: "q-condition-details",
            answerKey: "condition_details",
            label: "Condition details",
            type: "textarea",
            required: true,
            visibleIf: [{ field: "has_condition", op: "equals", value: "yes" }],
          },
          {
            id: "q-medications",
            answerKey: "medications",
            label: "Medications",
            type: "repeater",
            metadata: {
              collection: "array",
              fields: [
                { id: "f-name", answerKey: "name", label: "Medication name", type: "text" },
                { id: "f-date", answerKey: "started_on", label: "Started", type: "dateParts" },
              ],
            },
          },
          {
            id: "q-date",
            answerKey: "last_checked",
            label: "Last checked",
            type: "dateParts",
          },
        ],
      }),
    ],
  };
}

function legacyStartDefinition() {
  return {
    id: "preview-e2e-legacy",
    visaType: VISA_TYPE,
    visaContexts: ["482"],
    visaContext: "482",
    schemaVersion: 1,
    revision: 1,
    status: "draft",
    pages: [
      pageDefinition({
        id: "start",
        route: "/intake/temporary-work/start",
        title: "Begin here",
        order: 1,
        metadata: {
          renderer: "legacy",
          workflowPage: "start",
          originalTitle: "Getting started",
          removedQuestions: [
            { id: "removed-started", answerKey: "started", label: "I confirm the information is mine", type: "checkbox" },
          ],
        },
      }),
    ],
  };
}

async function openPreview(page, { token, definition }) {
  const origin = new URL(page.url()).origin;
  await page.evaluate((src) => {
    const frame = document.createElement("iframe");
    frame.id = "preview-frame";
    frame.src = src;
    frame.style.cssText = "width:1280px;height:900px;border:0;position:fixed;inset:0;background:#fff;";
    window.__previewMessages = [];
    if (window.__previewListener) window.removeEventListener("message", window.__previewListener);
    window.__previewListener = (event) => {
      if (event.origin === window.location.origin && event.source === frame.contentWindow && event.data?.channel === "ply-questionnaire-preview") {
        window.__previewMessages.push(event.data);
      }
    };
    window.addEventListener("message", window.__previewListener);
    document.body.appendChild(frame);
  }, `${origin}/preview/bootstrap?token=${encodeURIComponent(token)}`);

  const frame = page.frameLocator("#preview-frame");
  await expect(frame.getByTestId("client-preview-banner")).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => window.__previewMessages.some((message) => message.type === "ply:preview:ready"))).toBe(true);
  await postDefinition(page, definition);
  return frame;
}

async function postDefinition(page, definition) {
  await page.evaluate((payload) => {
    const frame = document.getElementById("preview-frame");
    frame?.contentWindow?.postMessage({
      channel: "ply-questionnaire-preview",
      type: "ply:preview:definition",
      definition: payload,
    }, window.location.origin);
  }, definition);
}

async function navigatePreview(page, route, profileId = null) {
  await page.evaluate(({ nextRoute, nextProfileId }) => {
    const frame = document.getElementById("preview-frame");
    frame?.contentWindow?.postMessage({
      channel: "ply-questionnaire-preview",
      type: "ply:preview:navigate",
      route: nextRoute,
      ...(nextProfileId ? { profileId: nextProfileId } : {}),
    }, window.location.origin);
  }, { nextRoute: route, nextProfileId: profileId });
}

test.describe.configure({ mode: "default" });

test("Escape closes a questionnaire popup before asking to close the admin preview", async ({ page }) => {
  await page.goto("/preview/bootstrap");
  const token = signPreviewToken({
    route: "/intake/temporary-work/main-applicant/details",
    profileId: "preview-main-applicant",
    parentOrigin: new URL(page.url()).origin,
  });
  const frame = await openPreview(page, { token, definition: previewDefinition() });
  await expect(frame.getByTestId("input-family_name")).toBeVisible();
  await navigatePreview(page, "/intake/temporary-work/all-applicants/health");
  const addButton = frame.getByTestId("button-add-medications");
  await addButton.click();
  await expect(frame.getByTestId("dynamic-row-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(frame.getByTestId("dynamic-row-dialog")).toHaveCount(0);
  const closeRequests = () => page.evaluate(() =>
    window.__previewMessages.filter((message) => message.type === "ply:preview:close").length
  );
  expect(await closeRequests()).toBe(0);

  await addButton.focus();
  await page.keyboard.press("Tab");
  expect(await closeRequests()).toBe(0);
  await page.keyboard.press("Escape");
  await expect.poll(closeRequests).toBe(1);
});

test("unsaved builder definitions render in the real client renderer, with the real definition sidebar", async ({ page }) => {
  await page.goto("/preview/bootstrap");
  const token = signPreviewToken({
    route: "/intake/temporary-work/main-applicant/details",
    profileId: "preview-main-applicant",
    parentOrigin: new URL(page.url()).origin,
  });
  const frame = await openPreview(page, { token, definition: previewDefinition() });

  await expect(frame.getByText("Personal details", { exact: true }).first()).toBeVisible({ timeout: 60_000 });
  await expect(frame.getByTestId("input-family_name")).toBeVisible();
  await expect(frame.getByText("Preview family name", { exact: false }).first()).toBeVisible();

  // The sidebar is the Client Portal's DefinitionNavigation, limited to included groups and
  // ordered by the definition.
  const groupKeys = await frame.getByTestId("definition-nav-group").evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("data-group"))
  );
  expect(groupKeys).toEqual([
    "main-applicant",
    "spouse-partner",
    "children",
    "children",
    "all-applicants",
  ]);
  expect(groupKeys).not.toContain("non-migrating");

  // An unsaved wording edit appears without saving or activating the questionnaire.
  await postDefinition(page, previewDefinition({ revision: 2, familyLabel: "Unsaved label v2" }));
  await expect(frame.getByText("Unsaved label v2", { exact: false }).first()).toBeVisible({ timeout: 20_000 });

  // A builder-created section (no client page file) renders through the real catch-all route.
  await navigatePreview(page, "/intake/temporary-work/main-applicant/preview-extra");
  await expect(frame.getByText("Extra information", { exact: false }).first()).toBeVisible({ timeout: 30_000 });
  await expect(frame.getByTestId("input-extra_note")).toBeVisible();
});

test("conditions, required validation, repeaters and date fields behave like the client", async ({ page }) => {
  await page.goto("/preview/bootstrap");
  const token = signPreviewToken({
    route: "/intake/temporary-work/main-applicant/details",
    profileId: "preview-main-applicant",
    parentOrigin: new URL(page.url()).origin,
  });
  const frame = await openPreview(page, { token, definition: previewDefinition() });
  await expect(frame.getByText("Personal details", { exact: true }).first()).toBeVisible({ timeout: 60_000 });

  await navigatePreview(page, "/intake/temporary-work/all-applicants/health");
  await expect(frame.getByText("Health", { exact: true }).first()).toBeVisible({ timeout: 30_000 });

  const healthUrl = new URL(page.frames().find((candidate) => candidate !== page.mainFrame()).url());
  expect(healthUrl.pathname).toContain("/all-applicants/health");

  // Required validation blocks Continue and stays on the page.
  await frame.getByTestId("button-next").dispatchEvent("click");
  await expect(frame.locator('[aria-invalid="true"]').first()).toBeVisible();
  expect(new URL(page.frames().find((candidate) => candidate !== page.mainFrame()).url()).pathname)
    .toContain("/all-applicants/health");

  // Conditional follow-up appears only for "Yes".
  await expect(frame.getByTestId("textarea-condition_details")).toHaveCount(0);
  await frame.getByTestId("radio-has_condition-yes").click();
  await expect(frame.getByTestId("textarea-condition_details")).toBeVisible();

  // Repeater renders the real table + popup.
  await expect(frame.getByText("Last checked")).toBeVisible();
  await frame.getByTestId("button-add-medications").click();
  await expect(frame.getByTestId("dynamic-row-dialog")).toBeVisible();
  await frame.getByTestId("button-cancel").click();
  await expect(frame.getByTestId("dynamic-row-dialog")).toBeHidden();

  // Filling the required follow-up lets the page continue.
  await frame.getByTestId("textarea-condition_details").fill("Seasonal asthma");
  await frame.getByTestId("button-next").dispatchEvent("click");
  await expect.poll(
    () => new URL(page.frames().find((candidate) => candidate !== page.mainFrame()).url()).pathname,
    { timeout: 30_000 }
  ).not.toContain("/all-applicants/health");
});

test("preview answers survive compatible edits and stay separate between applicants", async ({ page }) => {
  await page.goto("/preview/bootstrap");
  const token = signPreviewToken({
    route: "/intake/temporary-work/main-applicant/details",
    profileId: "preview-main-applicant",
    parentOrigin: new URL(page.url()).origin,
  });
  const frame = await openPreview(page, { token, definition: previewDefinition() });
  await expect(frame.getByTestId("input-family_name")).toBeVisible({ timeout: 60_000 });

  await frame.getByTestId("input-family_name").fill("Main applicant answer");
  await frame.getByTestId("button-save").click();
  await expect(frame.getByTestId("input-family_name")).toHaveValue("Main applicant answer");

  // Reset clears the page answers (and remounts the legacy/dynamic page) without a reload.
  await frame.getByTestId("button-reset-preview-answers").dispatchEvent("click");
  await expect(frame.getByTestId("input-family_name")).toHaveValue("", { timeout: 15_000 });
  await frame.getByTestId("input-family_name").fill("Main applicant answer");
  await frame.getByTestId("button-save").dispatchEvent("click");

  // A compatible edit (wording/order change) keeps the answer.
  await postDefinition(page, previewDefinition({ revision: 2, familyLabel: "Preview family name v2" }));
  await expect(frame.getByText("Preview family name v2", { exact: false }).first()).toBeVisible({ timeout: 20_000 });
  await expect(frame.getByTestId("input-family_name")).toHaveValue("Main applicant answer");

  // Spouse answers are stored separately.
  await navigatePreview(page, "/intake/temporary-work/spouse-partner/details");
  await expect(frame.getByText("Spouse details", { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  await frame.getByTestId("input-spouse_notes").fill("Spouse answer");
  await frame.getByTestId("button-save").click();

  await navigatePreview(page, "/intake/temporary-work/main-applicant/details");
  await expect(frame.getByTestId("input-family_name")).toHaveValue("Main applicant answer");

  // Two children expand from the same template but keep separate answers.
  await navigatePreview(page, "/intake/temporary-work/children/preview-child-1/details");
  await expect(frame.getByText("Child details", { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  await frame.getByTestId("input-child_notes").fill("First child answer");
  await frame.getByTestId("button-save").click();

  await navigatePreview(page, "/intake/temporary-work/children/preview-child-2/details");
  await expect(frame.getByTestId("input-child_notes")).toHaveValue("");
});

test("unsaved answers and open popup fields survive compatible builder edits", async ({ page }) => {
  await page.goto("/preview/bootstrap");
  const token = signPreviewToken({
    route: "/intake/temporary-work/main-applicant/details",
    profileId: "preview-main-applicant",
    parentOrigin: new URL(page.url()).origin,
  });
  const frame = await openPreview(page, { token, definition: previewDefinition() });
  await frame.getByTestId("input-family_name").fill("Still being edited");
  await frame.getByTestId("radio-has_other_names-yes").click();
  await frame.getByTestId("input-other_names_details").fill("Unsaved conditional answer");

  const updated = previewDefinition({ revision: 2, familyLabel: "Changed while typing" });
  updated.pages[0].questions.reverse();
  updated.pages[0].questions.push({ id: "new", answerKey: "new_answer", type: "text", label: "New question", defaultValue: "New default" });
  await postDefinition(page, updated);
  await expect(frame.getByText("Changed while typing", { exact: false }).first()).toBeVisible();
  await expect(frame.getByTestId("input-family_name")).toHaveValue("Still being edited");
  await expect(frame.getByTestId("radio-has_other_names-yes")).toBeChecked();
  await expect(frame.getByTestId("input-other_names_details")).toHaveValue("Unsaved conditional answer");
  await expect(frame.getByTestId("input-new_answer")).toHaveValue("New default");

  await frame.getByTestId("button-reset-preview-answers").click();
  await expect(frame.getByTestId("input-family_name")).toHaveValue("");
  await expect(frame.getByTestId("input-new_answer")).toHaveValue("New default");

  await navigatePreview(page, "/intake/temporary-work/all-applicants/health");
  await frame.getByTestId("button-add-medications").click();
  await frame.getByTestId("input-name").fill("Sample medication");
  const popupUpdate = structuredClone(updated);
  popupUpdate.revision = 3;
  popupUpdate.pages.find((item) => item.id === "health").questions.find((item) => item.id === "q-medications").metadata.fields[0].label = "Changed popup label";
  await postDefinition(page, popupUpdate);
  await expect(frame.getByText("Changed popup label", { exact: true })).toBeVisible();
  await expect(frame.getByTestId("input-name")).toHaveValue("Sample medication");
  await frame.getByTestId("button-ok").click();

  popupUpdate.revision = 4;
  popupUpdate.pages.find((item) => item.id === "health").title = "Updated health section";
  await postDefinition(page, popupUpdate);
  await expect(frame.getByText("Updated health section", { exact: true }).first()).toBeVisible();
  await expect(frame.getByRole("cell", { name: "Sample medication", exact: true })).toBeVisible();
});

test("reopening the preview uses the new verified subclass and fresh sample answers", async ({ page }) => {
  await page.goto("/preview/bootstrap");
  const tokenArgs = {
    route: "/intake/temporary-work/main-applicant/details",
    profileId: "preview-main-applicant",
    parentOrigin: new URL(page.url()).origin,
  };
  const firstFrame = await openPreview(page, { token: signPreviewToken(tokenArgs), definition: previewDefinition() });
  await firstFrame.getByTestId("input-family_name").fill("Previous session answer");
  await firstFrame.getByTestId("button-save").click();
  await expect(firstFrame.getByTestId("client-preview-banner")).toContainText("Subclass 482");
  await page.evaluate(() => document.getElementById("preview-frame").remove());

  const definition186 = { ...previewDefinition(), id: "preview-e2e-186", visaContexts: ["186"], visaContext: "186" };
  const secondFrame = await openPreview(page, {
    token: signPreviewToken({ ...tokenArgs, visaContext: "186" }),
    definition: definition186,
  });
  await expect(secondFrame.getByTestId("client-preview-banner")).toContainText("Subclass 186");
  await expect(secondFrame.getByTestId("input-family_name")).toHaveValue("");
  await navigatePreview(page, "/intake/temporary-work/spouse-partner/details", "preview-spouse-partner");
  await expect(secondFrame.getByTestId("input-spouse_notes")).toBeVisible();
  await expect(secondFrame.getByTestId("client-preview-banner")).toContainText("Subclass 186");
});

test("invalid options and nested fields retain the last valid preview and its unsaved answers", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/preview/bootstrap");
  const token = signPreviewToken({
    route: "/intake/temporary-work/all-applicants/health",
    parentOrigin: new URL(page.url()).origin,
  });
  const frame = await openPreview(page, { token, definition: previewDefinition() });
  await frame.getByTestId("radio-has_condition-yes").click();
  await frame.getByTestId("textarea-condition_details").fill("Keep this unsaved answer");

  const corruptions = [
    (questions) => { questions[0].type = "select"; questions[0].options = "invalid options"; },
    (questions) => { questions[2].metadata.fields = "invalid fields"; },
    (questions) => { questions[2].metadata.fields[0] = null; },
    (questions) => { questions[2].metadata.fields[0].followUps = [{ id: "nested", answerKey: "nested", type: "select", options: {} }]; },
  ];
  for (const [index, corrupt] of corruptions.entries()) {
    const invalid = previewDefinition({ revision: index + 2 });
    corrupt(invalid.pages.find((item) => item.id === "health").questions);
    await postDefinition(page, invalid);
    await expect.poll(() => page.evaluate(() => window.__previewMessages.filter((message) => message.type === "ply:preview:invalid").length)).toBe(index + 1);
    await expect(frame.getByTestId("textarea-condition_details")).toHaveValue("Keep this unsaved answer");
    await expect(frame.getByTestId("button-add-medications")).toBeEnabled();
  }

  const corrected = previewDefinition({ revision: 10 });
  corrected.pages.find((item) => item.id === "health").questions[1].label = "Corrected question";
  await postDefinition(page, corrected);
  await expect(frame.getByText("Corrected question", { exact: false }).first()).toBeVisible();
  await expect(frame.getByTestId("textarea-condition_details")).toHaveValue("Keep this unsaved answer");
  expect(errors).toEqual([]);
});

test("legacy sections keep their real page and honour wording/removal overrides", async ({ page }) => {
  await page.goto("/preview/bootstrap");
  const token = signPreviewToken({
    route: "/intake/temporary-work/start",
    parentOrigin: new URL(page.url()).origin,
  });
  const frame = await openPreview(page, { token, definition: legacyStartDefinition() });

  // The hand-written start page is used (not a dynamic imitation) …
  await expect(frame.getByTestId("button-begin")).toBeVisible({ timeout: 60_000 });
  // … its wording is replaced through QuestionnaireCopyProvider …
  await expect(frame.getByRole("heading", { name: "Begin here" })).toBeVisible();
  // … and the removed checkbox is hidden, so Continue is available.
  await expect(frame.getByTestId("checkbox-started")).toBeHidden();
  await expect(frame.getByTestId("button-begin")).toBeEnabled();
  await frame.getByTestId("button-begin").dispatchEvent("click");
  await expect.poll(
    () => new URL(page.frames().find((candidate) => candidate !== page.mainFrame()).url()).pathname,
    { timeout: 30_000 }
  ).toContain("/intake/profile");
});

test("preview is isolated, rejects unauthorised sessions and untrusted messages", async ({ page }) => {
  const requests = [];
  page.on("request", (request) => requests.push(request.url()));

  await page.goto("/preview/bootstrap");
  const origin = new URL(page.url()).origin;
  const token = signPreviewToken({
    route: "/intake/temporary-work/main-applicant/details",
    profileId: "preview-main-applicant",
    parentOrigin: origin,
  });
  const frame = await openPreview(page, { token, definition: previewDefinition() });
  await expect(frame.getByTestId("input-family_name")).toBeVisible({ timeout: 60_000 });

  await frame.getByTestId("input-family_name").fill("Never persisted");
  await frame.getByTestId("button-save").click();
  await navigatePreview(page, "/intake/temporary-work/all-applicants/health");
  await expect(frame.getByText("Health", { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1_200);

  const persisted = await page.evaluate(() => ({
    appDrafts: Object.keys(localStorage).filter((key) => key.startsWith("ply:app:")),
    applications: localStorage.getItem("ply:applications"),
  }));
  expect(persisted.appDrafts).toEqual([]);
  expect(persisted.applications).toBeNull();
  expect(requests.filter((url) => (
    url.includes("/api/intake/crm-sync")
    || url.includes("/api/intake/sync-dependent")
    || url.includes("/api/profile/sync-zoho")
    || url.includes("/api/deals/")
    || url.includes("/api/uploads/")
  ))).toEqual([]);

  // Messages from another window (not the parent) are ignored.
  await page.evaluate(() => {
    const helper = document.createElement("iframe");
    helper.srcdoc = "<script>parent.document.getElementById('preview-frame').contentWindow.postMessage({channel:'ply-questionnaire-preview',type:'ply:preview:definition',definition:{id:'hijack',visaType:'temporary-work',visaContexts:['482'],revision:99,pages:[]}}, '*')</" + "script>";
    document.body.appendChild(helper);
  });
  await page.waitForTimeout(600);
  await expect(frame.getByText("Health", { exact: true }).first()).toBeVisible();

  // Wrong channel is ignored too.
  await page.evaluate(() => {
    const target = document.getElementById("preview-frame");
    target.contentWindow.postMessage({ channel: "not-ours", type: "ply:preview:definition", definition: {} }, location.origin);
  });
  await page.waitForTimeout(300);
  await expect(frame.getByText("Health", { exact: true }).first()).toBeVisible();

  // A token signed with a different secret never starts a preview.
  const badToken = signPreviewToken({
    route: "/intake/temporary-work/start",
    parentOrigin: origin,
    secret: "not-the-shared-secret",
  });
  await page.goto(`/preview/bootstrap?token=${encodeURIComponent(badToken)}`);
  await expect(page.getByText(/could not be verified|expired/i).first()).toBeVisible();
  await expect(page).toHaveURL(/\/preview\/bootstrap/);
  await expect(page.getByText("Nothing was changed in any real application.")).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("ply:questionnairePreviewSession"))).toBeNull();
});
