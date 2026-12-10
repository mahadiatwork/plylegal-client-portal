"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { draftStore } from "@/stores/draftStore";
import {
  PREVIEW_CHANNEL,
  PREVIEW_MESSAGE,
  createLocationMessage,
  isAllowedPreviewRoute,
  validateDefinitionMessage,
  validateInboundPreviewMessage,
} from "@/lib/questionnairePreview/protocol";
import {
  getPreviewPeople,
  isPreviewSessionActive,
  markPreviewInvalid,
  readStoredPreviewSession,
  setPreviewDefinition,
} from "@/lib/questionnairePreview/runtime";

const PREVIEW_SUPPRESSED_ENDPOINTS = [
  "/api/intake/crm-sync",
  "/api/intake/sync-dependent",
  "/api/intake/dependents",
  "/api/profile/sync-zoho",
  "/api/deals/",
  "/api/uploads/",
  "/api/questionnaires/definition",
];

function isSuppressedPreviewRequest(input) {
  const url = typeof input === "string" ? input : input?.url || "";
  return PREVIEW_SUPPRESSED_ENDPOINTS.some((endpoint) => url.includes(endpoint));
}

function previewStubResponse(url) {
  if (url.includes("/api/questionnaires/definition")) {
    return { success: false, definition: null, skipped: true, reason: "preview" };
  }
  if (url.includes("/api/uploads/") || url.includes("/api/intake/dependents")) {
    return { success: true, uploads: [], documents: [], dependents: [], contact: null, skipped: true, reason: "preview" };
  }
  return { success: true, skipped: true, state: "idle", reason: "preview" };
}

function postToParent(message, origin) {
  if (typeof window === "undefined" || window.parent === window || !origin) return;
  window.parent.postMessage(message, origin);
}

/**
 * Lives inside the Client Portal. While a preview session is active it:
 * - loads the throw-away sample draft into the stores (already isolated at the adapter level),
 * - accepts the builder's unsaved definition over postMessage after validating origin/source,
 * - navigates on request,
 * - blocks any client API call that could persist, sync, upload or submit.
 */
export function PreviewSessionProvider({ children }) {
  const router = useRouter();
  const pathname = usePathname();
  const sessionRef = useRef(null);
  const hydratedSessionIdRef = useRef(null);
  const originalFetchRef = useRef(null);

  // Network-boundary isolation, installed for the lifetime of the app.
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    if (originalFetchRef.current) return undefined;
    originalFetchRef.current = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      if (isPreviewSessionActive() && isSuppressedPreviewRequest(input)) {
        const url = typeof input === "string" ? input : input?.url || "";
        return new Response(JSON.stringify(previewStubResponse(url)), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return originalFetchRef.current(input, init);
    };
    return () => {
      if (originalFetchRef.current) {
        window.fetch = originalFetchRef.current;
        originalFetchRef.current = null;
      }
    };
  }, []);

  // Hydrate as soon as a session appears. This also covers the redirect from /preview/bootstrap,
  // because the pathname changes after the session is stored.
  useEffect(() => {
    if (typeof window === "undefined") return;
    // Bootstrap must verify its new token before a previous tab session can be used.
    if (pathname === "/preview/bootstrap") {
      hydratedSessionIdRef.current = null;
      sessionRef.current = null;
      return;
    }
    const session = readStoredPreviewSession();
    if (!session || hydratedSessionIdRef.current === session.sid) return;
    hydratedSessionIdRef.current = session.sid;
    sessionRef.current = null;

    void draftStore.enterPreviewMode(session).then(() => {
      if (hydratedSessionIdRef.current !== session.sid) return;
      sessionRef.current = session;
      draftStore.refreshPreviewPeople();
      postToParent(
        { channel: PREVIEW_CHANNEL, type: PREVIEW_MESSAGE.READY, people: getPreviewPeople() },
        session.parentOrigin
      );
    });
  }, [pathname]);

  // Receive the builder's definition / navigation / reset messages.
  useEffect(() => {
    if (typeof window === "undefined" || pathname === "/preview/bootstrap") return undefined;

    const handleMessage = async (event) => {
      const session = sessionRef.current;
      if (!session) return;

      const validation = validateInboundPreviewMessage({
        data: event.data,
        origin: event.origin,
        source: event.source,
        expectedOrigin: session.parentOrigin,
        expectedSource: window.parent,
      });
      if (!validation.ok) return;
      const message = validation.message;

      if (message.type === PREVIEW_MESSAGE.REQUEST_DEFINITION) {
        postToParent(
          { channel: PREVIEW_CHANNEL, type: PREVIEW_MESSAGE.READY, people: getPreviewPeople() },
          session.parentOrigin
        );
        return;
      }

      if (message.type === PREVIEW_MESSAGE.DEFINITION) {
        const result = validateDefinitionMessage(message);
        if (!result.ok) {
          const reason = result.errors?.[0] || "Invalid questionnaire definition";
          markPreviewInvalid(reason);
          postToParent(
            { channel: PREVIEW_CHANNEL, type: PREVIEW_MESSAGE.INVALID, reason },
            session.parentOrigin
          );
          return;
        }
        setPreviewDefinition(message.definition);
        draftStore.refreshPreviewPeople();
        // Included groups may have changed; tell the builder which sample people are available.
        postToParent(
          { channel: PREVIEW_CHANNEL, type: PREVIEW_MESSAGE.PEOPLE, people: getPreviewPeople() },
          session.parentOrigin
        );
        return;
      }

      if (message.type === PREVIEW_MESSAGE.NAVIGATE) {
        if (!isAllowedPreviewRoute(message.route, { visaType: session.visaType })) return;
        if (message.profileId) draftStore.setActiveProfile(message.profileId);
        const params = new URLSearchParams();
        if (message.profileId) params.set("profileId", message.profileId);
        const query = params.toString();
        router.push(query ? `${message.route}?${query}` : message.route);
        return;
      }

      if (message.type === PREVIEW_MESSAGE.RESET) {
        await draftStore.resetPreviewAnswers();
        const route = message.route && isAllowedPreviewRoute(message.route, { visaType: session.visaType })
          ? message.route
          : session.route;
        router.push(route);
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, [pathname, router]);

  // Keyboard events do not cross iframe boundaries. Let the admin close its preview dialog,
  // while Escape inside a questionnaire popup continues to dismiss only that popup.
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      const session = sessionRef.current;
      if (!session || !isPreviewSessionActive()) return;
      if (document.querySelector('dialog[open], [role="dialog"], [role="alertdialog"]')) return;
      postToParent({ channel: PREVIEW_CHANNEL, type: PREVIEW_MESSAGE.CLOSE }, session.parentOrigin);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Keep the parent in step with the current location.
  useEffect(() => {
    const session = sessionRef.current;
    if (!session || typeof window === "undefined") return;
    const profileId = new URLSearchParams(window.location.search).get("profileId");
    postToParent(
      createLocationMessage({ route: pathname, profileId }),
      session.parentOrigin
    );
  }, [pathname]);

  return children;
}
