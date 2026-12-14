/** Choices for "Linked Passport": the main applicant's passports, labelled the way the old Visas pages did. */

function isRecord(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function mainApplicantPassports(draft = {}) {
  const profiles = Array.isArray(draft?.profiles) ? draft.profiles : [];
  const main = profiles.find((profile) => profile?.relationship === "main_applicant") || profiles[0];
  const sources = [
    main ? draft?.profiles_data?.[String(main.id)]?.identity : null,
    draft?.protection_identity,
    draft?.mainApplicant?.identity,
    draft?.partner_main_applicant?.identity,
    draft?.temporary_work_identity,
  ];
  const found = sources.find((source) => isRecord(source) && Array.isArray(source.passports) && source.passports.length);
  return found ? found.passports.filter(isRecord) : [];
}

export function getQuestionnairePassportOptions(draft = {}) {
  return mainApplicantPassports(draft).map((passport, index) => {
    const label = passport.document_number
      ? `${passport.document_number} - ${passport.name || "Unnamed"}`
      : `Passport ${index + 1}`;
    return { value: label, label };
  });
}
