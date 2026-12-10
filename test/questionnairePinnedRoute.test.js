import assert from "node:assert/strict";
import { test } from "node:test";
import { Module } from "node:module";
import path from "node:path";
import { build } from "esbuild";
import { NextRequest } from "next/server.js";
import { getFirebaseIdentityAuth } from "../src/lib/firebaseIdentity.js";
import { temporaryWork482Definition } from "../src/lib/questionnaires/temporaryWork482.definition.js";

const bundled = await build({
  entryPoints: ["app/api/questionnaires/definition/route.js"], bundle: true, write: false,
  platform: "node", format: "cjs", packages: "external", logLevel: "silent",
  plugins: [{
    name: "questionnaire-database-test",
    setup(builder) {
      builder.onResolve({ filter: /(?:^|\/)firebase-admin(?:\.js)?$/ }, () => ({ path: "database", namespace: "test" }));
      builder.onLoad({ filter: /.*/, namespace: "test" }, () => ({
        contents: "export function getDb() { return globalThis.__pinnedTestDatabase; }",
      }));
    },
  }],
});
const filename = path.resolve("test", "questionnaire-pinned-route-bundle.cjs");
const routeModule = new Module(filename);
routeModule.filename = filename;
routeModule.paths = Module._nodeModulePaths(path.dirname(filename));
routeModule._compile(bundled.outputFiles[0].text, filename);
const { GET } = routeModule.exports;

function setup(t) {
  const previous = { ...process.env };
  t.after(() => { process.env = previous; delete globalThis.__pinnedTestDatabase; });
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "questionnaire-test";
  t.mock.method(getFirebaseIdentityAuth(), "verifyIdToken", async (token) => {
    if (token !== "signed-client-token") throw new Error("Invalid token");
    return { uid: "applicant-1" };
  });
  const definitions = new Map();
  const revisions = new Map();
  const reads = [];
  const store = { questionnaireDefinitions: definitions, questionnaireDefinitionRevisions: revisions };
  globalThis.__pinnedTestDatabase = {
    ok: true,
    db: {
      collection(name) {
        assert.ok(store[name], `unexpected collection ${name}`);
        reads.push(name);
        const map = store[name];
        return {
          where() { return { get: async () => ({ docs: [...map].filter(([, value]) => value.status === "active").map(([id, value]) => ({ id, data: () => value })) }) }; },
          doc: (id) => ({ get: async () => ({ id, exists: map.has(id), data: () => map.get(id) }), collection: () => ({ get: async () => ({ docs: [] }) }) }),
        };
      },
    },
  };
  return { definitions, revisions, reads };
}

const request = (query) => new NextRequest(`https://portal.example/api/questionnaires/definition?${query}`, {
  headers: { Authorization: "Bearer signed-client-token" },
});
const base = () => structuredClone(temporaryWork482Definition);
const pinnedQuery = (id, revision) => `definitionId=${id}&revision=${revision}&visaType=temporary-work&visaContext=482`;

test("an older, now-inactive version is returned from its saved snapshot", async (t) => {
  const { definitions, revisions } = setup(t);
  definitions.set("old", { ...base(), status: "archived", revision: 9 });
  definitions.set("new", { ...base(), status: "active", revision: 1 });
  revisions.set("old__4", { ...base(), status: "active", revision: 4, title: "As the client saw it" });
  const { definition } = await (await GET(request(pinnedQuery("old", 4)))).json();
  assert.equal(definition.id, "old");
  assert.equal(definition.revision, 4);
  assert.equal(definition.title, "As the client saw it");
  assert.equal(definition.updatedBy, undefined);
});

test("later edits to the live document do not change a pinned revision", async (t) => {
  const { definitions, revisions } = setup(t);
  definitions.set("live", { ...base(), status: "active", revision: 8, title: "Edited later" });
  revisions.set("live__7", { ...base(), status: "active", revision: 7, title: "Original" });
  assert.equal((await (await GET(request(pinnedQuery("live", 7)))).json()).definition.title, "Original");
});

test("without a snapshot the stored document is used when it was published", async (t) => {
  const { definitions } = setup(t);
  definitions.set("old", { ...base(), status: "archived", revision: 3 });
  assert.equal((await (await GET(request(pinnedQuery("old", 3)))).json()).definition.id, "old");
});

test("drafts and other audiences can never be fetched this way", async (t) => {
  const { definitions, revisions } = setup(t);
  definitions.set("secret-draft", { ...base(), status: "draft", revision: 2 });
  revisions.set("secret-draft__2", { ...base(), status: "draft", revision: 2 });
  assert.deepEqual(await (await GET(request(pinnedQuery("secret-draft", 2)))).json(), { success: true, definition: null });
  revisions.set("other__1", { ...base(), visaContexts: ["186"], status: "active", revision: 1 });
  assert.equal((await (await GET(request(pinnedQuery("other", 1)))).json()).definition, null);
  assert.equal((await (await GET(request(pinnedQuery("missing", 1)))).json()).definition, null);
});

test("an unknown revision of a known version finds nothing rather than something else", async (t) => {
  setup(t);
  assert.equal((await (await GET(request(pinnedQuery("nope", 99)))).json()).definition, null);
});

test("bad revision values are rejected before any database read", async (t) => {
  const { reads } = setup(t);
  for (const query of [
    "definitionId=old&revision=abc",
    "definitionId=old&revision=-1",
    "definitionId=old&revision=99999999999",
    "revision=3&visaType=temporary-work",
  ]) {
    assert.equal((await GET(request(query))).status, 400, query);
  }
  assert.deepEqual(reads, []);
});

test("requests without a revision behave exactly as before", async (t) => {
  const { definitions } = setup(t);
  definitions.set("archived", { ...base(), status: "archived" });
  assert.equal((await (await GET(request("definitionId=archived&visaType=temporary-work&visaContext=482"))).json()).definition, null);
  definitions.set("current", { ...base(), status: "active", revision: 5 });
  assert.equal((await (await GET(request("visaType=temporary-work&visaContext=482"))).json()).definition.id, "current");
});
