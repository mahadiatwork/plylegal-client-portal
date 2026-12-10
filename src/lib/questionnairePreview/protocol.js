/**
 * Message contract between the admin questionnaire builder (parent) and the embedded
 * Client Portal preview (iframe child).
 *
 * The admin streams its current, possibly unsaved, questionnaire definition into the child.
 * Everything the child accepts is validated here so a malformed or hostile message can never
 * replace the definition, navigate the preview or touch answers. Pure module: safe to unit test
 * with node --test and to import on both sides of the wire.
 */

import { validatePreviewQuestions } from "./questions.js";

export const PREVIEW_CHANNEL = "ply-questionnaire-preview";

export const PREVIEW_MESSAGE = Object.freeze({
  READY: "ply:preview:ready",
  REQUEST_DEFINITION: "ply:preview:request-definition",
  DEFINITION: "ply:preview:definition",
  PEOPLE: "ply:preview:people",
  NAVIGATE: "ply:preview:navigate",
  RESET: "ply:preview:reset",
  LOCATION: "ply:preview:location",
  INVALID: "ply:preview:invalid",
  CLOSE: "ply:preview:close",
});

const KNOWN_MESSAGE_TYPES = new Set(Object.values(PREVIEW_MESSAGE));
const MAX_DEFINITION_PAGES = 500;
const MAX_QUESTIONS_PER_PAGE = 500;

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value, max = 4000) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}

/**
 * Structural sanity check for an unsaved definition. Deliberately permissive about content
 * (an administrator may be mid-edit) but strict enough that the preview cannot render
 * something that would crash the real renderer.
 */
export function validatePreviewDefinition(definition) {
  const errors = [];
  if (!isPlainObject(definition)) {
    return { ok: false, errors: ["Definition must be an object."] };
  }
  if (!isNonEmptyString(definition.visaType, 80)) errors.push("Missing visaType.");
  if (!Array.isArray(definition.pages)) {
    errors.push("Missing pages array.");
    return { ok: false, errors };
  }
  if (definition.pages.length > MAX_DEFINITION_PAGES) errors.push("Too many pages.");

  const seenRoutes = new Set();
  const seenIds = new Set();
  definition.pages.forEach((page, pageIndex) => {
    if (!isPlainObject(page)) {
      errors.push(`Page ${pageIndex + 1} is not an object.`);
      return;
    }
    if (!isNonEmptyString(page.id, 300)) errors.push(`Page ${pageIndex + 1} is missing an id.`);
    else if (seenIds.has(page.id)) errors.push(`Duplicate page id "${page.id}".`);
    else seenIds.add(page.id);
    if (!isNonEmptyString(page.route, 600) || !page.route.startsWith("/intake/")) {
      errors.push(`Page ${pageIndex + 1} needs an /intake route.`);
      return;
    }
    const route = page.route.split("?")[0];
    if (seenRoutes.has(route)) errors.push(`Duplicate route "${route}".`);
    else seenRoutes.add(route);

    if (page.questions !== undefined && !Array.isArray(page.questions)) {
      errors.push(`Page "${page.id}" questions must be an array.`);
      return;
    }
    const questions = page.questions || [];
    if (questions.length > MAX_QUESTIONS_PER_PAGE) errors.push(`Page "${page.id}" has too many questions.`);
    validatePreviewQuestions(questions, `Page "${page.id}" questions`, errors);
  });

  return { ok: errors.length === 0, errors };
}

export function isAllowedPreviewOrigin(origin, allowedOrigin) {
  return typeof origin === "string" && origin.length > 0 && origin === allowedOrigin;
}

/**
 * Validate an inbound window message before acting on it.
 *
 * @param {object} input
 * @param {unknown} input.data          event.data
 * @param {string} input.origin         event.origin
 * @param {Window|null} input.source    event.source
 * @param {string} input.expectedOrigin the origin the preview session was issued for
 * @param {Window|null} input.expectedSource the parent window the child must accept
 */
export function validateInboundPreviewMessage({
  data,
  origin,
  source,
  expectedOrigin,
  expectedSource,
}) {
  if (!isAllowedPreviewOrigin(origin, expectedOrigin)) {
    return { ok: false, reason: "origin_not_allowed" };
  }
  if (!expectedSource || source !== expectedSource) {
    return { ok: false, reason: "source_not_allowed" };
  }
  if (!isPlainObject(data) || data.channel !== PREVIEW_CHANNEL) {
    return { ok: false, reason: "bad_channel" };
  }
  if (!KNOWN_MESSAGE_TYPES.has(data.type)) {
    return { ok: false, reason: "unknown_type" };
  }
  return { ok: true, message: data };
}

/** A definition message is only valid once its payload passes the structural check. */
export function validateDefinitionMessage(message) {
  if (!isPlainObject(message) || message.type !== PREVIEW_MESSAGE.DEFINITION) {
    return { ok: false, errors: ["Not a definition message."] };
  }
  return validatePreviewDefinition(message.definition);
}

/**
 * Only internal questionnaire routes may be navigated. This keeps a compromised parent from
 * sending the iframe to an arbitrary path (login, admin, external URLs).
 */
export function isAllowedPreviewRoute(route, { visaType } = {}) {
  if (typeof route !== "string" || !route.startsWith("/intake/")) return false;
  if (route.includes("//") || route.includes("..") || /[<>]/.test(route)) return false;
  if (visaType && !route.startsWith(`/intake/${visaType}/`)) return false;
  return true;
}

/** Build a location message for the parent. */
export function createLocationMessage({ route, profileId = null }) {
  return {
    channel: PREVIEW_CHANNEL,
    type: PREVIEW_MESSAGE.LOCATION,
    route: String(route || "").split("?")[0],
    ...(profileId ? { profileId } : {}),
  };
}
