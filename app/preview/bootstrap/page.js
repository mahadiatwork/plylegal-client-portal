"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { storePreviewSession } from "@/lib/questionnairePreview/runtime";
import { draftStore } from "@/stores/draftStore";

/**
 * Entry point for the admin builder's embedded preview.
 *
 * URL: /preview/bootstrap?token=<short-lived admin-signed token>
 * The token is exchanged server-side for a routing session, stored in this tab's sessionStorage,
 * then the iframe is redirected to the real intake route. The token is not reused afterwards and
 * the questionnaire definition is never part of the URL.
 */
export default function PreviewBootstrapPage() {
  const router = useRouter();
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      // A reopened iframe shares sessionStorage with its predecessor. Retire that
      // session before exchanging the new token, including when verification fails.
      draftStore.exitPreviewMode();
      const token = new URLSearchParams(window.location.search).get("token") || "";
      if (!token) {
        setError("This preview link is missing its session token.");
        return;
      }
      try {
        const response = await fetch("/api/preview/session", {
          method: "POST",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload?.success || !payload.session) {
          if (cancelled) return;
          setError(
            payload?.reason === "expired"
              ? "This preview session has expired. Open the Client preview from the builder again."
              : "This preview session could not be verified."
          );
          return;
        }
        if (cancelled) return;
        const session = payload.session;
        storePreviewSession(session);
        const params = new URLSearchParams();
        if (session.profileId) params.set("profileId", session.profileId);
        const query = params.toString();
        router.replace(query ? `${session.route}?${query}` : session.route);
      } catch {
        if (!cancelled) setError("Could not start the preview. Check your connection and try again.");
      }
    }

    bootstrap();
    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#E5EAFF] px-6">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-md">
        <h1 className="text-lg font-semibold text-slate-900">Client preview</h1>
        {error ? (
          <>
            <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>
            <p className="mt-2 text-xs text-slate-500">Nothing was changed in any real application.</p>
          </>
        ) : (
          <p role="status" className="mt-3 text-sm text-slate-600">Preparing the preview…</p>
        )}
      </div>
    </div>
  );
}
