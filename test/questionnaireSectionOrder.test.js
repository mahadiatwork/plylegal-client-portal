import assert from "node:assert/strict";
import { test } from "node:test";
import { getActiveDefinitionNavigation, getAllRoutes, getNextRoute, getPreviousRoute, setActiveNavigationDefinition, setNonMigratingMembersGetter, setProfilesGetter } from "../src/lib/routes.js";
import { getAllowedProfileRelationships, getRouteAvailability } from "../src/lib/questionnaires/navigation.js";
import { getSectionOrderIssues, orderQuestionnaireSections, sectionOrderRoute } from "../src/lib/questionnaires/sectionOrder.js";
import { getQuestionnaireDefinitionIssues } from "../src/lib/questionnaires/validation.js";

const profiles = [
  { id: "main", relationship: "main_applicant" },
  { id: "spouse", relationship: "spouse" },
  { id: "child-a", relationship: "child" },
  { id: "child-b", relationship: "child" },
];

for (const [visaType, context] of [["temporary-work", "482"], ["temporary-work", "186"], ["partner", null], ["protection", null]]) {
  test(`${context || visaType}: sidebar section order and both navigation directions agree for every person`, (t) => {
    setProfilesGetter(() => profiles);
    setNonMigratingMembersGetter(() => [{ id: "family-a" }, { id: "family-b" }]);
    setActiveNavigationDefinition(null);
    t.after(() => { setActiveNavigationDefinition(null); setProfilesGetter(() => []); setNonMigratingMembersGetter(() => []); });
    const before = getAllRoutes(visaType, context);
    const routes = [...new Set(before.map(sectionOrderRoute))];
    const groups = ["main-applicant", "spouse-partner", "children/child-profile", "non-migrating/member-profile", "family-sponsor", "relationships", "all-applicants"];
    const sectionOrder = groups.flatMap((group) => routes.filter((route) => route.startsWith(`/intake/${visaType}/${group}/`)).reverse());
    const definition = { visaType, navigation: { mode: "ordered", sectionOrder } };
    assert.deepEqual(getSectionOrderIssues(definition), []);
    setActiveNavigationDefinition(definition);
    const ordered = getAllRoutes(visaType, context);
    assert.deepEqual([...ordered].sort(), [...before].sort(), "all original routes and profiles are kept");
    assert.notDeepEqual(ordered, before);
    assert.equal(getActiveDefinitionNavigation(visaType), null, "legacy progress and submission checks stay in use");
    assert.equal(getAllowedProfileRelationships(definition), null);
    assert.deepEqual(getRouteAvailability(definition, `/intake/${visaType}/non-migrating`), { reachable: true });
    for (const suffix of ["start", "profile", "non-migrating", "submit"]) {
      assert.equal(ordered.indexOf(`/intake/${visaType}/${suffix}`), before.indexOf(`/intake/${visaType}/${suffix}`));
    }
    // The sidebar calls the same sorter per person; global navigation sorts the entire route list.
    for (const profile of profiles) {
      const own = (href) => href.includes(`profileId=${profile.id}`) || href.includes(`/children/${profile.id}/`);
      assert.deepEqual(orderQuestionnaireSections(before.filter(own), definition, (href) => href), ordered.filter(own));
    }
    const comparable = (href) => {
      const [pathname, query = ""] = href.split("?");
      const params = new URLSearchParams(query);
      // Navigation adds the child profile query; the sidebar can identify a child from its path.
      if (pathname.includes("/children/")) params.delete("profileId");
      return pathname + (params.size ? `?${params}` : "");
    };
    ordered.forEach((href, index) => {
      const next = getNextRoute(href, visaType, null, context);
      const previous = getPreviousRoute(href, visaType, null, context);
      assert.equal(next && comparable(next), ordered[index + 1] || null, href);
      assert.equal(previous && comparable(previous), ordered[index - 1] || null, href);
    });
    setActiveNavigationDefinition(null);
    assert.deepEqual(getAllRoutes(visaType, context), before, "switching questionnaires clears saved ordering");
  });
}

test("partial ordering leaves fallback sections fixed, does not mix people, and preserves unconfigured navigation", () => {
  const definition = { navigation: { mode: "ordered", sectionOrder: ["/intake/partner/main-applicant/identity", "/intake/partner/main-applicant/details"] } };
  const routes = ["details", "fallback", "identity"].map((section) => ({ href: `/intake/partner/main-applicant/${section}` }));
  assert.deepEqual(orderQuestionnaireSections(routes, definition), [routes[2], routes[1], routes[0]]);
  assert.equal(orderQuestionnaireSections(routes, null), routes);
  assert.equal(orderQuestionnaireSections(routes, { navigation: { mode: "definition", groups: [] } }), routes);
});

test("client validation accepts the ordering schema and rejects invalid routes", () => {
  const base = { id: "order", title: "Order", version: "1.0.0", visaType: "temporary-work", visaContexts: ["482"], status: "draft", schemaVersion: 1, revision: 0, pages: [] };
  const good = { ...base, navigation: { mode: "ordered", sectionOrder: ["/intake/temporary-work/main-applicant/details"] } };
  assert.deepEqual(getQuestionnaireDefinitionIssues(good), []);
  for (const sectionOrder of [null, ["/intake/temporary-work/submit"], ["/intake/partner/main-applicant/details"], [...good.navigation.sectionOrder, ...good.navigation.sectionOrder]]) {
    assert.ok(getQuestionnaireDefinitionIssues({ ...base, navigation: { mode: "ordered", sectionOrder } }).some((issue) => issue.includes("navigation.sectionOrder")));
  }
});
