/*
 * "Import details" button on dynamic questionnaire pages.
 *
 * A page opts in with page.metadata.crmImport = { source, title, description, buttonLabel }.
 * The only source so far is "spouseDependent": the spouse/partner record the CRM holds for the
 * signed-in client (from /api/intake/dependents). The rules are the same ones the old Partner
 * spouse Details page used.
 */

export const firstText = (...values) => {
  for (const value of values) {
    if (value === null || value === undefined) continue;
    const text = String(value).trim();
    if (text) return text;
  }
  return "";
};

const normalizeNumberString = (value) => {
  const text = firstText(value);
  if (!text) return "";
  const number = Number(text);
  return Number.isFinite(number) ? String(number) : text;
};

const normalizeGender = (value) => {
  const lower = firstText(value).toLowerCase();
  if (lower === "m" || lower === "male") return "Male";
  if (lower === "f" || lower === "female") return "Female";
  if (lower === "other") return "Other";
  return "";
};

export const isSpouseDependent = (dependent) => {
  const relationship = firstText(dependent?.relationship, dependent?.Relationship_to_Applicant).toLowerCase();
  return relationship.includes("spouse") || relationship.includes("partner") || relationship.includes("de facto");
};

export function buildSpouseImportValues(dependent) {
  return {
    family_name: firstText(dependent?.family_name, dependent?.lastName, dependent?.Last_Name),
    given_names: firstText(dependent?.given_names, dependent?.firstName, dependent?.First_Name),
    preferred_names: firstText(dependent?.preferred_names, dependent?.preferredName),
    gender: normalizeGender(firstText(dependent?.gender, dependent?.Gender)),
    birth_day: normalizeNumberString(dependent?.birth_day),
    birth_month: normalizeNumberString(dependent?.birth_month),
    birth_year: firstText(dependent?.birth_year),
    country_of_birth: firstText(dependent?.country_of_birth, dependent?.countryOfBirth),
    suburb_of_birth: firstText(dependent?.suburb_of_birth, dependent?.suburbOfBirth),
    city_of_birth: firstText(dependent?.city_of_birth, dependent?.cityOfBirth),
    state_of_birth: firstText(dependent?.state_of_birth, dependent?.stateOfBirth),
  };
}

/** Returns only the non-empty imported values, or null when the CRM has no matching record. */
export function buildCrmImportValues(source, dependents = []) {
  if (source !== "spouseDependent") return null;
  const spouse = (Array.isArray(dependents) ? dependents : []).find(isSpouseDependent);
  if (!spouse) return null;
  const values = buildSpouseImportValues(spouse);
  return Object.fromEntries(Object.entries(values).filter(([, value]) => Boolean(firstText(value))));
}
