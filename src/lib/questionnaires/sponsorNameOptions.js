/**
 * Choices for "Choose Sponsor Name" on the Family Sponsor Identity page: the sponsor's own name followed by
 * every other name entered on the sponsor's Other Personal Details page, worded the way the old page did
 * ("Given Names Family Name"). Only names with both parts are offered.
 */

function isRecord(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

export function getQuestionnaireSponsorNameOptions(draft = {}) {
  const details = isRecord(draft?.familySponsor?.details) ? draft.familySponsor.details : {};
  const names = [];
  if (details.given_names && details.family_name) names.push(`${details.given_names} ${details.family_name}`);
  (Array.isArray(details.other_names) ? details.other_names : []).filter(isRecord).forEach((other) => {
    if (other.given_names && other.family_name) names.push(`${other.given_names} ${other.family_name}`);
  });
  return names.map((name) => ({ value: name, label: name }));
}
