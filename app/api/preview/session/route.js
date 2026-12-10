import { NextResponse } from "next/server";
import { verifyQuestionnairePreviewToken } from "@/lib/questionnairePreview/token";

export const dynamic = "force-dynamic";

/**
 * Exchanges a short-lived admin-issued preview token for the routing session the iframe uses.
 * The token is verified here (server side) with the shared PREVIEW_TOKEN_SECRET; the definition
 * itself never travels in a URL.
 */
export async function POST(request) {
  const body = await request.json().catch(() => null);
  const token = body && typeof body.token === "string" ? body.token : "";
  const result = verifyQuestionnairePreviewToken(token);
  if (!result.ok) {
    return NextResponse.json({ success: false, reason: result.reason }, { status: 401 });
  }
  return NextResponse.json(
    { success: true, session: result.session },
    { headers: { "Cache-Control": "no-store" } }
  );
}
