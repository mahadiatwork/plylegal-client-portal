import { getQuestionnaireNameTokens, getQuestionnaireSpousePresentation } from "./presentation.js";

/**
 * Choices for "Select the person who was previously sponsored by your Sponsor": the main applicant, the
 * spouse/partner, the children and the sponsor's own family members, worded "Name (Type)". The saved value is
 * the old id ("main-applicant", "spouse-partner", "child-0", "family-member-0") so existing answers still resolve.
 * `name` is the plain name used in the table.
 */

function isRecord(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

const fullName = (person) => (person?.given_names && person?.family_name ? `${person.given_names} ${person.family_name}` : "");

function childNames(draft) {
  const legacy = draft?.mainApplicant?.family?.children;
  if (Array.isArray(legacy) && legacy.length) return legacy.filter(isRecord).map(fullName);
  const profiles = Array.isArray(draft?.profiles) ? draft.profiles : [];
  return profiles
    .filter((profile) => profile?.relationship === "child")
    .map((profile) => fullName({ ...(draft?.profiles_data?.[String(profile.id)]?.details || {}), ...profile }));
}

export function getQuestionnaireSponsoredPersonOptions(draft = {}) {
  const people = [];
  const add = (id, name, type) => { if (name) people.push({ value: id, label: `${name} (${type})`, name }); };

  const mainName = getQuestionnaireNameTokens(draft).mainApplicantName;
  if (mainName && mainName !== "Main Applicant") add("main-applicant", mainName, "Main Applicant");

  const spouse = getQuestionnaireSpousePresentation(draft);
  if (spouse.exists && spouse.name && spouse.name !== "Spouse/Partner") add("spouse-partner", spouse.name, "Spouse/Partner");

  childNames(draft).forEach((name, index) => add(`child-${index}`, name, "Child"));

  const members = draft?.familySponsor?.details?.family_members;
  (Array.isArray(members) ? members : []).forEach((member, index) => add(`family-member-${index}`, isRecord(member) ? fullName(member) : "", "Family Member"));
  return people;
}
