/**
 * Fictional sample applicants for the admin "Client preview".
 *
 * A preview must never touch a real application, so it is seeded with invented people. Which
 * people exist follows the questionnaire's included groups, so a preview of a questionnaire
 * without a Spouse/Partner group does not invent a spouse.
 */

import { getIncludedGroupKeys } from "../questionnaires/navigation.js";

export const PREVIEW_PROFILE_IDS = Object.freeze({
  main: "preview-main-applicant",
  spouse: "preview-spouse-partner",
  child1: "preview-child-1",
  child2: "preview-child-2",
  other: "preview-other-family-1",
});

const SAMPLE_PEOPLE = {
  main: {
    id: PREVIEW_PROFILE_IDS.main,
    relationship: "main_applicant",
    given_names: "Priya",
    family_name: "Sample",
    gender: "Female",
    birth_day: "14",
    birth_month: "March",
    birth_year: "1991",
    email: "priya.sample@example.com",
    phone: "0400 000 001",
  },
  spouse: {
    id: PREVIEW_PROFILE_IDS.spouse,
    relationship: "spouse",
    given_names: "Daniel",
    family_name: "Sample",
    gender: "Male",
    birth_day: "2",
    birth_month: "September",
    birth_year: "1989",
    email: "daniel.sample@example.com",
    phone: "0400 000 002",
  },
  child1: {
    id: PREVIEW_PROFILE_IDS.child1,
    relationship: "child",
    given_names: "Mia",
    family_name: "Sample",
    gender: "Female",
    birth_day: "21",
    birth_month: "June",
    birth_year: "2015",
  },
  child2: {
    id: PREVIEW_PROFILE_IDS.child2,
    relationship: "child",
    given_names: "Noah",
    family_name: "Sample",
    gender: "Male",
    birth_day: "7",
    birth_month: "January",
    birth_year: "2018",
  },
};

const OTHER_FAMILY = {
  id: PREVIEW_PROFILE_IDS.other,
  relationship: "parent",
  passport: {
    given_names: "Margaret",
    family_name: "Sample",
    country_of_passport: "Australia",
    passport_number: "PX0000001",
    date_of_birth: "1955-04-18",
  },
};

/** Groups this definition includes; a non definition-driven questionnaire includes every group. */
export function getPreviewIncludedGroups(definition) {
  return getIncludedGroupKeys(definition);
}

/**
 * Build the seed draft. `profiles` drive the client sidebar, the profile switcher and
 * per-applicant answer scoping, exactly as a real draft does.
 */
export function buildSampleDraft({ visaType, visaContext = null, definition } = {}) {
  const groups = new Set(getPreviewIncludedGroups(definition));
  const profiles = [SAMPLE_PEOPLE.main];
  if (groups.has("spouse-partner")) profiles.push(SAMPLE_PEOPLE.spouse);
  if (groups.has("children")) profiles.push(SAMPLE_PEOPLE.child1, SAMPLE_PEOPLE.child2);

  const nonMigratingMembers = groups.has("non-migrating") ? [structuredClone(OTHER_FAMILY)] : [];

  return {
    started: true,
    visaContext: visaContext || null,
    profiles: profiles.map((profile) => ({ ...profile })),
    profiles_data: {},
    non_migrating_members: nonMigratingMembers,
    selectedDependentIds: [],
    excludedDependentIds: [],
    preview: true,
  };
}

/** Options for the "Preview as" selector, ordered main → spouse → children → other. */
export function getPreviewProfileOptions(draft) {
  const options = [];
  (draft?.profiles || []).forEach((profile) => {
    const label = [profile.given_names, profile.family_name].filter(Boolean).join(" ").trim();
    options.push({
      id: profile.id,
      relationship: profile.relationship,
      groupKey:
        profile.relationship === "main_applicant"
          ? "main-applicant"
          : profile.relationship === "spouse" || profile.relationship === "de_facto"
            ? "spouse-partner"
            : profile.relationship === "child"
              ? "children"
              : "other",
      label: label || "Unnamed applicant",
    });
  });
  (draft?.non_migrating_members || []).forEach((member) => {
    const label = [member.passport?.given_names, member.passport?.family_name].filter(Boolean).join(" ").trim();
    options.push({
      id: member.id,
      relationship: "other",
      groupKey: "non-migrating",
      label: label || "Unnamed family member",
    });
  });
  return options;
}

export function defaultPreviewProfileId(draft) {
  return (
    (draft?.profiles || []).find((profile) => profile.relationship === "main_applicant")?.id ||
    draft?.profiles?.[0]?.id ||
    null
  );
}
