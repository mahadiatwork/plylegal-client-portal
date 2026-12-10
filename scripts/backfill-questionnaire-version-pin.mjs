/**
 * One-time script: keep clients who ALREADY started a questionnaire on the version they were shown.
 *
 * Run it after the "keep started clients on their version" portal code is live and BEFORE the first
 * new questionnaire version is published. It adds one small field (questionnaireVersionPin) to each
 * started client's saved progress. It changes nothing else, and never touches the questionnaire itself.
 *
 *   Look only (default, changes nothing):
 *     node scripts/backfill-questionnaire-version-pin.mjs --key=path\to\service-account.json
 *
 *   Really write (needs the project id typed again as a safety check):
 *     node scripts/backfill-questionnaire-version-pin.mjs --key=... --apply --confirm-project=<project id>
 *
 *   Undo a previous run using the log file it wrote:
 *     node scripts/backfill-questionnaire-version-pin.mjs --key=... --undo=pin-backfill-log-XXXX.json --apply --confirm-project=<project id>
 */
import fs from "node:fs";
import { pathToFileURL } from "node:url";

export const PIN_FIELD = "questionnaireVersionPin";
const VISA_TYPES = new Set(["temporary-work", "partner", "protection"]);

function contextsOf(definition = {}) {
  if (Array.isArray(definition.visaContexts)) {
    return definition.visaContexts.filter((c) => typeof c === "string" && c.trim()).map((c) => c.trim());
  }
  if (typeof definition.visaContext === "string" && definition.visaContext.trim()) return [definition.visaContext.trim()];
  return [];
}

function millis(value) {
  if (typeof value?.toMillis === "function") return value.toMillis();
  if (Number.isFinite(value?.seconds)) return value.seconds * 1000;
  if (typeof value === "string") { const p = Date.parse(value); return Number.isFinite(p) ? p : 0; }
  return 0;
}

/** Same rules the portal uses to choose the active questionnaire for a visa type and context. */
export function selectActive(definitions, { visaType, visaContext }) {
  return [...definitions]
    .filter((d) => {
      if (d.status !== "active" || d.visaType !== visaType) return false;
      const contexts = contextsOf(d);
      if (contexts.length === 0) return true;
      return Boolean(visaContext) && contexts.includes(visaContext);
    })
    .sort((a, b) => {
      const spec = (contextsOf(b).length > 0 ? 1 : 0) - (contextsOf(a).length > 0 ? 1 : 0);
      if (spec) return spec;
      const upd = millis(b.updatedAt) - millis(a.updatedAt);
      if (upd) return upd;
      const ver = String(b.version || "").localeCompare(String(a.version || ""), undefined, { numeric: true });
      if (ver) return ver;
      return String(a.id || "").localeCompare(String(b.id || ""));
    })[0] || null;
}

export function visaTypeOfApplication(application = {}) {
  const code = String(application.visaTypeCode || application.type || "");
  return VISA_TYPES.has(code) ? code : "temporary-work";
}

export function validPin(value) {
  return Boolean(value && typeof value === "object" && typeof value.id === "string" && value.id &&
    Number.isInteger(Number(value.revision)) && Number(value.revision) >= 0);
}

/**
 * Decides, for each application, whether to stamp a pin. Pure: no database access.
 * items: [{ applicationId, application, draft }] (draft = saved questionnaire data or null)
 */
export function planPins(items, definitions, now = new Date()) {
  const plan = { stamp: [], alreadyPinned: [], notStarted: [], needsAttention: [] };
  for (const { applicationId, application, draft } of items) {
    if (!draft) { plan.notStarted.push({ applicationId, reason: "no saved progress" }); continue; }
    if (validPin(draft[PIN_FIELD])) { plan.alreadyPinned.push({ applicationId }); continue; }
    if (draft.started !== true) { plan.notStarted.push({ applicationId, reason: "not started" }); continue; }
    const visaType = visaTypeOfApplication(application);
    const visaContext = visaType === "temporary-work" ? (typeof draft.visaContext === "string" ? draft.visaContext.trim() : "") : "";
    if (visaType === "temporary-work" && !["482", "186"].includes(visaContext)) {
      plan.needsAttention.push({ applicationId, reason: "temporary work application has no 482/186 context saved" });
      continue;
    }
    const definition = selectActive(definitions, { visaType, visaContext });
    if (!definition) { plan.needsAttention.push({ applicationId, reason: `no active questionnaire for ${visaType}${visaContext ? "/" + visaContext : ""}` }); continue; }
    if (!Number.isInteger(Number(definition.revision))) { plan.needsAttention.push({ applicationId, reason: `active questionnaire ${definition.id} has no revision number` }); continue; }
    plan.stamp.push({
      applicationId,
      pin: {
        id: definition.id,
        revision: Number(definition.revision),
        visaType: definition.visaType,
        visaContexts: contextsOf(definition),
        pinnedAt: now.toISOString(),
        source: "backfill",
      },
    });
  }
  return plan;
}

function arg(name) {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : null;
}

async function main() {
  const keyPath = arg("key");
  const apply = process.argv.includes("--apply");
  const confirmProject = arg("confirm-project");
  const undoFile = arg("undo");
  if (!keyPath) { console.error("Missing --key=<path to service account json>"); process.exit(1); }

  const serviceAccount = JSON.parse(fs.readFileSync(keyPath, "utf8"));
  const projectId = serviceAccount.project_id;
  const { default: admin } = await import("firebase-admin");
  const { FieldValue } = await import("firebase-admin/firestore");
  admin.initializeApp({ credential: admin.credential.cert(serviceAccount), projectId });
  const db = admin.firestore();

  console.log(`Project: ${projectId}`);
  console.log(apply ? "MODE: WRITE" : "MODE: LOOK ONLY (nothing will be changed)");
  if (apply && confirmProject !== projectId) {
    console.error(`Refusing to write. Add --confirm-project=${projectId} to confirm this is the project you mean.`);
    process.exit(1);
  }

  if (undoFile) {
    const log = JSON.parse(fs.readFileSync(undoFile, "utf8"));
    if (log.projectId !== projectId) { console.error("That log belongs to a different project. Stopping."); process.exit(1); }
    console.log(`Undo: ${log.stamped.length} records to clear.`);
    if (!apply) { console.log("Look only: run again with --apply to undo."); return; }
    for (const { applicationId } of log.stamped) {
      const ref = db.doc(`applications/${applicationId}/data/questionnaire`);
      const snap = await ref.get();
      if (snap.exists && snap.data()?.[PIN_FIELD]?.source === "backfill") await ref.update({ [PIN_FIELD]: FieldValue.delete() });
    }
    console.log("Undo finished.");
    return;
  }

  const defSnap = await db.collection("questionnaireDefinitions").where("status", "==", "active").get();
  const definitions = defSnap.docs.map((d) => ({ ...d.data(), id: d.id }));
  console.log(`Active questionnaires found: ${definitions.length}`);
  for (const d of definitions) console.log(`  - ${d.id}  ${d.visaType} ${contextsOf(d).join("/") || "(all)"}  revision ${d.revision}`);

  const appSnap = await db.collection("applications").get();
  const items = [];
  for (let i = 0; i < appSnap.docs.length; i += 200) {
    const slice = appSnap.docs.slice(i, i + 200);
    const drafts = await db.getAll(...slice.map((a) => db.doc(`applications/${a.id}/data/questionnaire`)));
    slice.forEach((a, idx) => items.push({ applicationId: a.id, application: a.data(), draft: drafts[idx].exists ? drafts[idx].data() : null }));
  }

  const plan = planPins(items, definitions);
  for (const entry of plan.stamp) {
    const snap = await db.doc(`questionnaireDefinitionRevisions/${entry.pin.id}__${entry.pin.revision}`).get();
    entry.snapshotExists = snap.exists;
  }
  console.log(`Applications checked: ${items.length}`);
  console.log(`  Would be marked:        ${plan.stamp.length}`);
  console.log(`  Already marked:         ${plan.alreadyPinned.length}`);
  console.log(`  Not started (skipped):  ${plan.notStarted.length}`);
  console.log(`  Need a human look:      ${plan.needsAttention.length}`);
  const noSnapshot = plan.stamp.filter((e) => !e.snapshotExists).length;
  if (noSnapshot) console.log(`  Note: ${noSnapshot} point to a version with no saved snapshot; the portal falls back to the current copy of that version.`);
  for (const n of plan.needsAttention) console.log(`  ! ${n.applicationId}: ${n.reason}`);

  if (!apply) { console.log("\nLook only. Nothing was changed. Run again with --apply and --confirm-project to write."); return; }

  const stamped = [];
  for (const { applicationId, pin } of plan.stamp) {
    const ref = db.doc(`applications/${applicationId}/data/questionnaire`);
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists || validPin(snap.data()?.[PIN_FIELD])) return;
      tx.update(ref, { [PIN_FIELD]: pin });
      stamped.push({ applicationId, pin });
    });
  }
  const logName = `pin-backfill-log-${Date.now()}.json`;
  fs.writeFileSync(logName, JSON.stringify({ projectId, writtenAt: new Date().toISOString(), stamped }, null, 2));
  console.log(`\nMarked ${stamped.length} applications. Log saved to ${logName} (keep it; it lets you undo).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error("Stopped:", error.message); process.exit(1); });
}
