/**
 * Client-side preview runtime.
 *
 * An activated preview owns a throw-away, in-memory draft/completion/application state. The
 * real stores are never asked to persist while a preview is active: `getEffectiveAdapter()`
 * routes every adapter call here (see `lib/adapters/effective.js`), and the CRM/submission
 * service guards return "skipped" results.
 *
 * This module must not import React or any store: stores import it to decide whether they are
 * in preview mode.
 */

import { proxy } from "valtio";
import { PREVIEW_CHANNEL, PREVIEW_MESSAGE } from "./protocol.js";
import { getIncludedGroupKeys } from "../questionnaires/navigation.js";
import {
  buildSampleDraft,
  defaultPreviewProfileId,
  getPreviewProfileOptions,
} from "./sampleApplicants.js";

export const PREVIEW_SESSION_STORAGE_KEY = "ply:questionnairePreviewSession";

export const PREVIEW_APPLICATION_ID = "preview-application";

export const previewRuntime = proxy({
  active: false,
  session: null,
  definition: null,
  invalid: false,
  invalidReason: "",
  ready: false,
  // Bumped on "Reset preview answers" so the rendered page remounts and re-reads the draft.
  resetNonce: 0,
});

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function clone(value) {
  return value === undefined ? value : JSON.parse(JSON.stringify(value));
}

export function readStoredPreviewSession() {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(PREVIEW_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw);
    if (!isPlainObject(session)) return null;
    if (typeof session.sid !== "string" || !session.sid) return null;
    if (typeof session.visaType !== "string" || !session.visaType) return null;
    if (typeof session.parentOrigin !== "string" || !session.parentOrigin) return null;
    if (!Number.isFinite(session.expiresAt) || session.expiresAt <= Date.now()) {
      window.sessionStorage.removeItem(PREVIEW_SESSION_STORAGE_KEY);
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

export function storePreviewSession(session) {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(PREVIEW_SESSION_STORAGE_KEY, JSON.stringify(session));
}

export function clearStoredPreviewSession() {
  if (typeof window === "undefined") return;
  window.sessionStorage.removeItem(PREVIEW_SESSION_STORAGE_KEY);
}

/**
 * True while a preview is active. Also recognises a stored session before the provider has
 * hydrated (first render after the bootstrap redirect), so the client never flashes the real
 * signed-out state.
 */
export function isPreviewSessionActive() {
  if (previewRuntime.active) return true;
  return Boolean(readStoredPreviewSession());
}

export function getPreviewSession() {
  return previewRuntime.session || readStoredPreviewSession();
}

export function getPreviewDefinition() {
  return previewRuntime.definition;
}

function buildPreviewApplication(session) {
  const now = new Date().toISOString();
  return {
    id: PREVIEW_APPLICATION_ID,
    reference: "PREVIEW",
    type: session?.visaType === "temporary-work"
      ? (session.visaContext === "186"
        ? "Employer Nomination (subclass 186)"
        : "Skills in Demand (subclass 482)")
      : session?.visaType === "partner"
        ? "Partner Visa (subclass 820)"
        : "Protection Visa (subclass 866)",
    visaTypeCode: session?.visaType || "temporary-work",
    visaContext: session?.visaContext || null,
    status: "Draft",
    userId: "preview-user",
    createdAt: now,
    updatedAt: now,
    preview: true,
  };
}

function createPreviewAdapter() {
  const state = {
    session: null,
    draft: {},
    completion: {},
    prefill: null,
    applications: [],
    appData: new Map(),
  };

  return {
    __preview: true,
    configure(session) {
      state.session = session;
      state.applications = [buildPreviewApplication(session)];
    },
    getConfiguration() {
      return state.session;
    },
    reset({ draft = {}, completion = {} } = {}) {
      state.draft = clone(draft) || {};
      state.completion = clone(completion) || {};
    },
    snapshot() {
      return {
        draft: clone(state.draft) || {},
        completion: clone(state.completion) || {},
      };
    },

    // Draft
    async saveDraft(data) {
      state.draft = clone(data) || {};
      return { success: true, skipped: true, reason: "preview" };
    },
    async loadDraft() {
      return clone(state.draft) || {};
    },
    async clearDraft() {
      state.draft = {};
      return { success: true, skipped: true, reason: "preview" };
    },
    async saveCompletionStatus(completionStatus) {
      state.completion = clone(completionStatus) || {};
      return { success: true, skipped: true, reason: "preview" };
    },
    async loadCompletionStatus() {
      return clone(state.completion) || {};
    },
    async setPrefill(value) {
      state.prefill = value;
    },
    async getPrefill() {
      return state.prefill;
    },

    // Auth is never used in preview mode, but the interface must not throw.
    async login() {
      return { success: true, user: { id: "preview-user", email: "preview@example.com" } };
    },
    async logout() {
      return { success: true };
    },
    async checkSession() {
      return { isAuthenticated: true, user: { id: "preview-user", email: "preview@example.com" }, profile: {} };
    },
    async getUser() {
      return { id: "preview-user", email: "preview@example.com" };
    },
    async getUserProfile() {
      return { profileCompleted: true, portalAccess: true, role: "user" };
    },
    async updateUserProfile() {
      return { success: true, skipped: true, reason: "preview" };
    },
    async markProfileComplete() {
      return { success: true, skipped: true, reason: "preview" };
    },

    // Applications (submission is simulated locally)
    async loadApplications() {
      return clone(state.applications) || [];
    },
    async getApplication(id) {
      return clone((state.applications || []).find((application) => application.id === id) || null);
    },
    async createApplication(app) {
      const application = { ...(app || {}), id: app?.id || `preview-${Date.now()}`, preview: true };
      state.applications = [...state.applications, application];
      return { success: true, application: clone(application) };
    },
    async updateApplication(id, updates) {
      const index = (state.applications || []).findIndex((application) => application.id === id);
      const base = index >= 0 ? state.applications[index] : buildPreviewApplication(state.session);
      const application = { ...base, ...(updates || {}), id: base.id || id, updatedAt: new Date().toISOString() };
      if (index >= 0) state.applications[index] = application;
      else state.applications = [...state.applications, application];
      return { success: true, application: clone(application), skipped: true, reason: "preview" };
    },
    async deleteApplication(id) {
      state.applications = (state.applications || []).filter((application) => application.id !== id);
      return { success: true, skipped: true, reason: "preview" };
    },
    async fetchDealsFromZoho() {
      return [];
    },

    // Per-application data (uploads, documents, tasks…) stays in memory.
    async loadAppData(appId, dataType) {
      return clone(state.appData.get(`${appId}:${dataType}`)) ?? null;
    },
    async saveAppData(appId, dataType, data) {
      state.appData.set(`${appId}:${dataType}`, clone(data));
      return { success: true, skipped: true, reason: "preview" };
    },
    async clearAppData(appId) {
      [...state.appData.keys()].forEach((key) => {
        if (key.startsWith(`${appId}:`)) state.appData.delete(key);
      });
      return { success: true, skipped: true, reason: "preview" };
    },

    async subscribeToAuth() { return () => {}; },
    async subscribeToDraft() { return () => {}; },
    async subscribeToApplications() { return () => {}; },
    async subscribeToAppData() { return () => {}; },
  };
}

let previewAdapter = null;

export function getPreviewAdapter() {
  if (!previewAdapter) previewAdapter = createPreviewAdapter();
  return previewAdapter;
}

/** The draft the preview should start from for a session. */
export function createPreviewSeed(session, definition = previewRuntime.definition) {
  return buildSampleDraft({
    visaType: session?.visaType,
    visaContext: session?.visaContext || null,
    definition,
  });
}

/**
 * Activate the runtime and seed the in-memory draft. Called by the provider once a verified
 * session is available, or when resetting that session's sample answers.
 */
export function activatePreviewSession(session, {
  definition = previewRuntime.session?.sid === session?.sid ? previewRuntime.definition : null,
} = {}) {
  const adapter = getPreviewAdapter();
  adapter.configure(session);
  const seed = createPreviewSeed(session, definition);
  adapter.reset({ draft: seed, completion: {} });
  previewRuntime.session = session;
  previewRuntime.definition = definition;
  previewRuntime.active = true;
  previewRuntime.invalid = false;
  previewRuntime.invalidReason = "";
  previewRuntime.ready = false;
  return seed;
}

export function deactivatePreviewSession() {
  clearStoredPreviewSession();
  previewRuntime.active = false;
  previewRuntime.session = null;
  previewRuntime.definition = null;
  previewRuntime.invalid = false;
  previewRuntime.invalidReason = "";
  previewRuntime.ready = false;
}

/**
 * Replace the definition. Keeps the existing in-memory draft so answers given for answer keys
 * that still exist survive compatible edits.
 */
export function setPreviewDefinition(definition) {
  previewRuntime.definition = clone(definition) || null;
  previewRuntime.invalid = false;
  previewRuntime.invalidReason = "";
}

export function markPreviewInvalid(reason) {
  previewRuntime.invalid = true;
  previewRuntime.invalidReason = String(reason || "Invalid questionnaire definition");
}

export function resetPreviewAnswers() {
  const session = previewRuntime.session || getPreviewSession();
  if (!session) return null;
  previewRuntime.resetNonce += 1;
  return activatePreviewSession(session, { definition: previewRuntime.definition });
}

export function getPreviewPeople() {
  const adapter = getPreviewAdapter();
  const { draft } = adapter.snapshot();
  const options = getPreviewProfileOptions(draft);
  if (!previewRuntime.definition) return options;
  // Only groups the current definition includes are offered in the "Preview as" selector.
  const included = new Set(getIncludedGroupKeys(previewRuntime.definition));
  return options.filter((person) => included.has(person.groupKey));
}

export function getDefaultPreviewProfileId() {
  const adapter = getPreviewAdapter();
  return defaultPreviewProfileId(adapter.snapshot().draft);
}

/** Convenience message for the admin side. */
export function createPreviewInvalidMessage(reason) {
  return {
    channel: PREVIEW_CHANNEL,
    type: PREVIEW_MESSAGE.INVALID,
    reason: String(reason || "Invalid questionnaire definition"),
  };
}
