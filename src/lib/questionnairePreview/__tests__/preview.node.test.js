import assert from "node:assert/strict";
import test from "node:test";
import {
  PREVIEW_MESSAGE,
  createLocationMessage,
  isAllowedPreviewRoute,
  validateDefinitionMessage,
  validateInboundPreviewMessage,
  validatePreviewDefinition,
} from "../protocol.js";
import {
  QUESTIONNAIRE_PREVIEW_TTL_SECONDS,
  createQuestionnairePreviewToken,
  verifyQuestionnairePreviewToken,
} from "../token.js";
import {
  PREVIEW_PROFILE_IDS,
  buildSampleDraft,
  getPreviewProfileOptions,
} from "../sampleApplicants.js";
import {
  activatePreviewSession,
  deactivatePreviewSession,
  getPreviewAdapter,
  getPreviewPeople,
  isPreviewSessionActive,
  previewRuntime,
  resetPreviewAnswers,
  setPreviewDefinition,
} from "../runtime.js";

const SECRET = "unit-test-preview-secret";
const SESSION = {
  sid: "sid-1",
  visaType: "temporary-work",
  visaContext: "482",
  route: "/intake/temporary-work/main-applicant/details",
  profileId: PREVIEW_PROFILE_IDS.main,
  parentOrigin: "http://localhost:3000",
  expiresAt: Date.now() + 60_000,
};

function definition(overrides = {}) {
  return {
    id: "test-definition",
    visaType: "temporary-work",
    visaContexts: ["482"],
    pages: [
      {
        id: "details",
        route: "/intake/temporary-work/main-applicant/details",
        title: "Personal details",
        questions: [
          { id: "q1", answerKey: "family_name", type: "text", label: "Family name" },
        ],
      },
    ],
    ...overrides,
  };
}

test("definition validation accepts a well-formed definition", () => {
  assert.deepEqual(validatePreviewDefinition(definition()), { ok: true, errors: [] });
});

test("preview rejects malformed options at every nested question level", () => {
  const choice = { id: "choice", answerKey: "choice", type: "select", label: "Choose" };
  for (const options of ["invalid", {}, null, [null], ["choice"], [{ value: "", label: "Empty" }], [{ value: "ok", label: {} }]]) {
    for (const wrap of [
      (question) => question,
      (question) => ({ ...choice, type: "text", followUps: [question] }),
      (question) => ({ ...choice, type: "repeater", metadata: { fields: [question] } }),
      (question) => ({ ...choice, type: "repeater", metadata: { fields: [{ ...choice, type: "text", followUps: [question] }] } }),
    ]) {
      const input = definition();
      input.pages[0].questions = [wrap({ ...choice, options })];
      const result = validateDefinitionMessage({ type: PREVIEW_MESSAGE.DEFINITION, definition: input });
      assert.equal(result.ok, false, JSON.stringify(input.pages[0].questions));
      assert.ok(result.errors.some((message) => message.includes("options")));
    }
  }
});

test("preview rejects malformed follow-up and repeater field collections", () => {
  for (const invalid of ["invalid", null, {}, [null], [{ id: "nested", type: "unsupported" }]]) {
    for (const patch of [{ followUps: invalid }, { metadata: { fields: invalid } }]) {
      const input = definition();
      input.pages[0].questions = [{ ...input.pages[0].questions[0], type: "repeater", ...patch }];
      assert.equal(validatePreviewDefinition(input).ok, false, JSON.stringify(patch));
    }
  }
});

test("preview accepts draft content, empty groups and valid nested options", () => {
  const input = definition();
  input.pages[0].questions.push(
    { id: "heading", type: "heading", label: "" },
    { id: "paragraph", type: "paragraph", label: "Explanatory text" },
    { id: "empty", answerKey: "empty", type: "repeater", metadata: { fields: [] } },
    { id: "rows", answerKey: "rows", type: "repeater", metadata: { fields: [
      { id: "choice", answerKey: "choice", type: "select", options: [{ value: "one", label: "One" }], followUps: [
        { id: "extra", answerKey: "extra", type: "text", label: "Details" },
      ] },
    ] } },
  );
  assert.deepEqual(validatePreviewDefinition(input), { ok: true, errors: [] });
});

test("a newly verified session clears the previous definition and sample answers", async () => {
  deactivatePreviewSession();
  activatePreviewSession(SESSION, { definition: definition() });
  await getPreviewAdapter().saveDraft({ marker: "old answer" });
  const nextSession = { ...SESSION, sid: "new-session", visaContext: "186" };
  activatePreviewSession(nextSession);
  assert.equal(previewRuntime.session.visaContext, "186");
  assert.equal(previewRuntime.definition, null);
  assert.equal((await getPreviewAdapter().loadDraft()).marker, undefined);
  assert.equal((await getPreviewAdapter().loadDraft()).visaContext, "186");
  deactivatePreviewSession();
});

test("definition validation rejects duplicates, bad routes and unsupported types", () => {
  const invalid = definition({
    pages: [
      { id: "a", route: "/intake/temporary-work/main-applicant/details", questions: [] },
      { id: "a", route: "https://evil.test/x", questions: [{ type: "exec" }] },
    ],
  });
  const result = validatePreviewDefinition(invalid);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((message) => message.includes("Duplicate page id")));
  assert.ok(result.errors.some((message) => message.includes("/intake route")));
});

test("inbound messages require the expected origin and source window", () => {
  const parentWindow = { name: "parent" };
  const otherWindow = { name: "other" };
  const message = { channel: "ply-questionnaire-preview", type: PREVIEW_MESSAGE.DEFINITION, definition: definition() };

  assert.equal(validateInboundPreviewMessage({
    data: message, origin: "http://evil.test", source: parentWindow,
    expectedOrigin: "http://localhost:3000", expectedSource: parentWindow,
  }).ok, false);

  assert.equal(validateInboundPreviewMessage({
    data: message, origin: "http://localhost:3000", source: otherWindow,
    expectedOrigin: "http://localhost:3000", expectedSource: parentWindow,
  }).ok, false);

  assert.equal(validateInboundPreviewMessage({
    data: { ...message, channel: "other" }, origin: "http://localhost:3000", source: parentWindow,
    expectedOrigin: "http://localhost:3000", expectedSource: parentWindow,
  }).ok, false);

  const accepted = validateInboundPreviewMessage({
    data: message, origin: "http://localhost:3000", source: parentWindow,
    expectedOrigin: "http://localhost:3000", expectedSource: parentWindow,
  });
  assert.equal(accepted.ok, true);
  assert.equal(validateDefinitionMessage(accepted.message).ok, true);
});

test("definition messages carrying an invalid definition are rejected", () => {
  const result = validateDefinitionMessage({
    channel: "ply-questionnaire-preview",
    type: PREVIEW_MESSAGE.DEFINITION,
    definition: { visaType: "temporary-work", pages: "nope" },
  });
  assert.equal(result.ok, false);
});

test("navigation only accepts internal routes for the preview visa", () => {
  assert.equal(isAllowedPreviewRoute("/intake/temporary-work/main-applicant/details", { visaType: "temporary-work" }), true);
  assert.equal(isAllowedPreviewRoute("/intake/partner/main-applicant/details", { visaType: "temporary-work" }), false);
  assert.equal(isAllowedPreviewRoute("/login", { visaType: "temporary-work" }), false);
  assert.equal(isAllowedPreviewRoute("/intake/temporary-work/../../admin", { visaType: "temporary-work" }), false);
});

test("location messages carry no query string", () => {
  assert.deepEqual(createLocationMessage({ route: "/intake/x?secret=1", profileId: "p1" }), {
    channel: "ply-questionnaire-preview",
    type: PREVIEW_MESSAGE.LOCATION,
    route: "/intake/x",
    profileId: "p1",
  });
});

test("preview tokens verify, expire and reject tampering", () => {
  const now = Date.UTC(2026, 0, 1);
  const token = createQuestionnairePreviewToken({
    visaType: "temporary-work",
    visaContext: "186",
    route: "/intake/temporary-work/main-applicant/details",
    profileId: PREVIEW_PROFILE_IDS.main,
    parentOrigin: "http://localhost:3000",
    sid: "sid-token",
    now,
    secret: SECRET,
  });
  const verified = verifyQuestionnairePreviewToken(token, { now, secret: SECRET });
  assert.equal(verified.ok, true);
  assert.equal(verified.session.visaContext, "186");
  assert.equal(verified.session.expiresAt, now + QUESTIONNAIRE_PREVIEW_TTL_SECONDS * 1000);

  assert.equal(verifyQuestionnairePreviewToken(token, {
    now: now + (QUESTIONNAIRE_PREVIEW_TTL_SECONDS + 1) * 1000,
    secret: SECRET,
  }).ok, false);

  assert.equal(verifyQuestionnairePreviewToken(`${token}x`, { now, secret: SECRET }).ok, false);
  assert.equal(verifyQuestionnairePreviewToken(token, { now, secret: "different" }).ok, false);
});

test("token creation refuses cross-visa routes and bad origins", () => {
  assert.throws(() => createQuestionnairePreviewToken({
    visaType: "temporary-work",
    route: "/intake/partner/main-applicant/details",
    parentOrigin: "http://localhost:3000",
    secret: SECRET,
  }));
  assert.throws(() => createQuestionnairePreviewToken({
    visaType: "temporary-work",
    route: "/intake/temporary-work/main-applicant/details",
    parentOrigin: "javascript:alert(1)",
    secret: SECRET,
  }));
});

test("sample applicants follow the questionnaire's included groups", () => {
  const mainOnly = buildSampleDraft({
    visaType: "temporary-work",
    visaContext: "482",
    definition: definition({ navigation: { mode: "definition", groups: ["main-applicant"] } }),
  });
  assert.deepEqual(mainOnly.profiles.map((profile) => profile.id), [PREVIEW_PROFILE_IDS.main]);
  assert.equal(mainOnly.non_migrating_members.length, 0);

  const family = buildSampleDraft({ visaType: "temporary-work", visaContext: "482", definition: definition() });
  const ids = family.profiles.map((profile) => profile.id);
  assert.ok(ids.includes(PREVIEW_PROFILE_IDS.spouse));
  assert.ok(ids.includes(PREVIEW_PROFILE_IDS.child1));
  assert.ok(ids.includes(PREVIEW_PROFILE_IDS.child2));
  assert.equal(family.non_migrating_members.length, 1);
  assert.equal(new Set(ids).size, ids.length);
});

test("preview profile options expose every sample person", () => {
  const draft = buildSampleDraft({ visaType: "temporary-work", definition: definition() });
  const options = getPreviewProfileOptions(draft);
  assert.ok(options.find((option) => option.id === PREVIEW_PROFILE_IDS.main && option.groupKey === "main-applicant"));
  assert.ok(options.find((option) => option.id === PREVIEW_PROFILE_IDS.spouse && option.groupKey === "spouse-partner"));
  assert.ok(options.find((option) => option.id === PREVIEW_PROFILE_IDS.child2 && option.groupKey === "children"));
});

test("the preview adapter holds answers in memory and resets without touching a real draft", async () => {
  deactivatePreviewSession();
  activatePreviewSession(SESSION, { definition: definition() });
  assert.equal(isPreviewSessionActive(), true);
  assert.equal(previewRuntime.active, true);

  const adapter = getPreviewAdapter();
  await adapter.saveDraft({ profiles: [{ id: PREVIEW_PROFILE_IDS.main }], marker: "preview-only" });
  assert.equal((await adapter.loadDraft()).marker, "preview-only");

  await adapter.saveCompletionStatus({ "temporary-work/start": true });
  assert.equal((await adapter.loadCompletionStatus())["temporary-work/start"], true);

  setPreviewDefinition(definition({ id: "updated" }));
  assert.equal(previewRuntime.definition.id, "updated");

  resetPreviewAnswers();
  const reset = await adapter.loadDraft();
  assert.equal(reset.marker, undefined);
  assert.ok(reset.profiles.length > 0);
  assert.equal((await adapter.loadCompletionStatus())["temporary-work/start"], undefined);
  assert.equal(previewRuntime.definition.id, "updated", "reset keeps the current definition");

  deactivatePreviewSession();
  assert.equal(isPreviewSessionActive(), false);
});

test("preview people are derived from the isolated draft", () => {
  deactivatePreviewSession();
  activatePreviewSession(SESSION, { definition: definition() });
  const people = getPreviewPeople();
  assert.ok(people.some((person) => person.id === PREVIEW_PROFILE_IDS.spouse));
  deactivatePreviewSession();
});
