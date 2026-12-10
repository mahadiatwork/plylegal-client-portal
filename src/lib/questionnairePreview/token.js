import { createHmac, timingSafeEqual, randomUUID } from "node:crypto";

/**
 * Short-lived, single-purpose preview session tokens.
 *
 * Minted by the admin portal after it authorises the staff member, verified here before the
 * Client Portal preview runtime activates. The token carries only routing/session metadata —
 * never the questionnaire definition and never a reusable client credential.
 *
 * Both apps read the same `PREVIEW_TOKEN_SECRET` (the secret already used for document
 * previews), so the client can verify a token it did not mint.
 */

export const QUESTIONNAIRE_PREVIEW_PURPOSE = "questionnaire-preview";
export const QUESTIONNAIRE_PREVIEW_TTL_SECONDS = 15 * 60;

function getPreviewSecret(env = process.env) {
  if (env.PREVIEW_TOKEN_SECRET) return env.PREVIEW_TOKEN_SECRET;
  // Local development convenience only. Production must configure a shared secret.
  return env.NODE_ENV === "production" ? "" : "ply-questionnaire-preview-dev-secret";
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isHttpOrigin(value) {
  if (typeof value !== "string" || value.length > 300) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") &&
      url.origin === value.replace(/\/$/, "") &&
      !url.username && !url.password;
  } catch {
    return false;
  }
}

function signToken(payload, secret) {
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", secret).update(encodedPayload).digest("base64url");
  return `${encodedPayload}.${signature}`;
}

/**
 * @param {object} input
 * @param {string} input.visaType
 * @param {string|null} input.visaContext
 * @param {string} input.route        internal `/intake/...` route to open first
 * @param {string|null} input.profileId
 * @param {string} input.parentOrigin admin portal origin allowed to message the iframe
 * @param {string} [input.sid]        session id (generated when omitted)
 * @param {number} [input.now]        epoch milliseconds, for tests
 * @param {string} [input.secret]
 */
export function createQuestionnairePreviewToken({
  visaType,
  visaContext = null,
  route,
  profileId = null,
  parentOrigin,
  sid,
  now = Date.now(),
  secret = getPreviewSecret(),
} = {}) {
  if (!secret) throw new Error("PREVIEW_TOKEN_SECRET is not configured");
  if (typeof visaType !== "string" || !/^[a-z][a-z0-9-]{1,40}$/.test(visaType)) {
    throw new Error("Invalid visa type");
  }
  if (!isHttpOrigin(parentOrigin)) throw new Error("Invalid parent origin");
  if (typeof route !== "string" || !route.startsWith(`/intake/${visaType}/`)) {
    throw new Error("Invalid preview route");
  }

  return signToken({
    purpose: QUESTIONNAIRE_PREVIEW_PURPOSE,
    sid: sid || randomUUID(),
    visaType,
    visaContext: visaContext === "186" || visaContext === "482" ? visaContext : null,
    route: route.split("?")[0],
    profileId: typeof profileId === "string" && profileId ? profileId.slice(0, 120) : null,
    parentOrigin,
    exp: Math.floor(now / 1000) + QUESTIONNAIRE_PREVIEW_TTL_SECONDS,
  }, secret);
}

/** @returns {{ok: true, session: object} | {ok: false, reason: string}} */
export function verifyQuestionnairePreviewToken(token, {
  now = Date.now(),
  secret = getPreviewSecret(),
} = {}) {
  if (!secret) return { ok: false, reason: "secret_not_configured" };
  if (typeof token !== "string" || token.length > 4096) return { ok: false, reason: "malformed" };

  const [encodedPayload, encodedSignature, extra] = token.split(".");
  if (!encodedPayload || !encodedSignature || extra) return { ok: false, reason: "malformed" };

  try {
    const expected = Buffer.from(
      createHmac("sha256", secret).update(encodedPayload).digest("base64url")
    );
    const actual = Buffer.from(encodedSignature);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      return { ok: false, reason: "bad_signature" };
    }

    const payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
    if (!isPlainObject(payload)) return { ok: false, reason: "malformed" };
    if (payload.purpose !== QUESTIONNAIRE_PREVIEW_PURPOSE) return { ok: false, reason: "wrong_purpose" };
    if (!Number.isFinite(payload.exp) || payload.exp <= Math.floor(now / 1000)) {
      return { ok: false, reason: "expired" };
    }
    if (typeof payload.sid !== "string" || !payload.sid) return { ok: false, reason: "missing_session" };
    if (typeof payload.visaType !== "string" || !isHttpOrigin(payload.parentOrigin)) {
      return { ok: false, reason: "malformed" };
    }
    if (typeof payload.route !== "string" || !payload.route.startsWith(`/intake/${payload.visaType}/`)) {
      return { ok: false, reason: "bad_route" };
    }

    return {
      ok: true,
      session: {
        sid: payload.sid,
        visaType: payload.visaType,
        visaContext: payload.visaContext === "186" || payload.visaContext === "482"
          ? payload.visaContext
          : null,
        route: payload.route.split("?")[0],
        profileId: typeof payload.profileId === "string" && payload.profileId ? payload.profileId : null,
        parentOrigin: payload.parentOrigin,
        expiresAt: payload.exp * 1000,
      },
    };
  } catch {
    return { ok: false, reason: "malformed" };
  }
}

export { getPreviewSecret };
