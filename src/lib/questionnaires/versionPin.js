/**
 * Keeps a client on the questionnaire version they started.
 *
 * When a client starts a questionnaire we remember which published version they were shown
 * (its id and revision) on their draft. From then on the portal asks for exactly that version,
 * even after a newer one has been published. Clients with nothing remembered (new clients) get
 * the version that is active, exactly as before.
 *
 * Everything here is small and pure so it can be tested without a browser.
 */

export const QUESTIONNAIRE_VERSION_PIN_FIELD = "questionnaireVersionPin";

const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const PIN_WAIT_LIMIT_MS = 2500;

let activePin = null;
let lastResolvedDefinition = null;
let pendingResolution = null;

function cleanContexts(value) {
  return Array.isArray(value)
    ? value.filter((context) => typeof context === "string" && context.trim()).map((context) => context.trim())
    : [];
}

/** Returns a safe pin object, or null when the value is missing or malformed. */
export function normalizeVersionPin(value) {
  if (!value || typeof value !== "object") return null;
  const id = typeof value.id === "string" ? value.id.trim() : "";
  const revision = Number(value.revision);
  if (!SAFE_ID.test(id) || !Number.isInteger(revision) || revision < 0) return null;
  return {
    id,
    revision,
    visaType: typeof value.visaType === "string" && value.visaType ? value.visaType : null,
    visaContexts: cleanContexts(value.visaContexts),
    pinnedAt: typeof value.pinnedAt === "string" ? value.pinnedAt : null,
  };
}

export function readVersionPin(draft) {
  return normalizeVersionPin(draft?.[QUESTIONNAIRE_VERSION_PIN_FIELD]);
}

/** Builds a pin from a published definition that came from the database. */
export function createVersionPin(definition, now = new Date()) {
  if (!definition || typeof definition !== "object") return null;
  return normalizeVersionPin({
    id: definition.id,
    revision: definition.revision,
    visaType: definition.visaType,
    visaContexts: Array.isArray(definition.visaContexts)
      ? definition.visaContexts
      : definition.visaContext ? [definition.visaContext] : [],
    pinnedAt: now.toISOString(),
  });
}

export function setActiveVersionPin(pin) {
  activePin = normalizeVersionPin(pin);
}

export function getActiveVersionPin() {
  return activePin;
}

/** Clears everything remembered about the previous application. */
export function resetVersionPinState() {
  activePin = null;
  lastResolvedDefinition = null;
}

/** The newest un-pinned (current) definition the portal loaded for this application. */
export function noteResolvedDefinition(definition) {
  if (definition && typeof definition === "object" && definition.id && Number.isInteger(Number(definition.revision))) {
    lastResolvedDefinition = definition;
  }
}

export function getLastResolvedDefinition() {
  return lastResolvedDefinition;
}

/**
 * If this application has a pin and the request is for the same questionnaire audience,
 * ask for that exact version instead of "whatever is active".
 */
export function applyVersionPin(args = {}) {
  const pin = activePin;
  if (!pin || args.definitionId) return args;
  if (args.visaType && pin.visaType && args.visaType !== pin.visaType) return args;
  if (pin.visaContexts.length > 0) {
    const requested = typeof args.visaContext === "string" ? args.visaContext.trim() : "";
    if (!requested || !pin.visaContexts.includes(requested)) return args;
  }
  return { ...args, definitionId: pin.id, revision: pin.revision, pinned: true };
}

/**
 * The draft is read at the same moment the questionnaire is first requested. Callers start a
 * resolution when the application changes and finish it once the draft has been read, so the
 * first questionnaire request waits for the pin instead of racing it. It gives up after a short
 * time so a missing draft read can never freeze the page.
 */
export function beginVersionPinResolution() {
  let finish;
  const promise = new Promise((resolve) => { finish = resolve; });
  const timer = setTimeout(finish, PIN_WAIT_LIMIT_MS);
  if (typeof timer?.unref === "function") timer.unref();
  pendingResolution = promise;
  return () => {
    clearTimeout(timer);
    finish();
    if (pendingResolution === promise) pendingResolution = null;
  };
}

export async function waitForVersionPin() {
  if (pendingResolution) await pendingResolution;
}
