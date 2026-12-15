import { COUNTRIES } from "../../reuseable/countries.js";
import { evaluateVisibleIf } from "./validation.js";

function isRecord(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function hasValue(value) {
  if (Array.isArray(value)) return value.some(hasValue);
  if (isRecord(value)) return Object.values(value).some(hasValue);
  return value !== undefined && value !== null && String(value).trim() !== "";
}

function getNestedOrLiteral(value, path) {
  if (!isRecord(value)) return undefined;
  const nested = String(path || "").split(".").filter(Boolean).reduce((current, key) => (
    isRecord(current) && Object.prototype.hasOwnProperty.call(current, key)
      ? current[key]
      : undefined
  ), value);
  if (nested !== undefined) return nested;
  return Object.prototype.hasOwnProperty.call(value, path) ? value[path] : undefined;
}

function isSpouseProfile(profile) {
  return ["spouse", "de_facto", "partner"].includes(profile?.relationship);
}

function displayName(profile, details = {}) {
  return [
    profile?.given_names || details?.given_names,
    profile?.family_name || details?.family_name,
  ].filter(Boolean).join(" ").trim();
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Age in whole years of the profile being filled in, or null when the date of birth is missing or incomplete. */
export function getQuestionnaireProfileAge(draft = {}, context = {}, today = new Date()) {
  const profiles = Array.isArray(draft?.profiles) ? draft.profiles : [];
  const profile = context.profileId
    ? profiles.find((candidate) => String(candidate.id) === String(context.profileId))
    : null;
  if (!profile) return null;
  const details = draft?.profiles_data?.[String(profile.id)]?.details || {};
  const pick = (...keys) => keys.map((key) => profile?.[key] ?? details?.[key]).find((value) => value !== undefined && value !== null && String(value).trim() !== "");
  const day = Number(pick("date_of_birth_day", "birth_day"));
  const yearValue = Number(pick("date_of_birth_year", "birth_year"));
  const monthValue = pick("date_of_birth_month", "birth_month");
  let month = MONTH_NAMES.indexOf(String(monthValue));
  if (month === -1 && /^\d+$/.test(String(monthValue ?? ""))) month = Number(monthValue) - 1;
  if (!day || !yearValue || month < 0 || month > 11) return null;
  let age = today.getFullYear() - yearValue;
  if (today.getMonth() < month || (today.getMonth() === month && today.getDate() < day)) age -= 1;
  return age;
}

function profilePresentation(draft, context = {}) {
  const profiles = Array.isArray(draft?.profiles) ? draft.profiles : [];
  const profile = context.profileId
    ? profiles.find((candidate) => String(candidate.id) === String(context.profileId))
    : null;
  if (profile) {
    return displayName(profile, draft?.profiles_data?.[String(profile.id)]?.details || "")
      || (isSpouseProfile(profile) ? "Spouse/Partner" : profile.relationship === "child" ? "Child" : "Main Applicant");
  }
  if (context.memberId) {
    const member = (draft?.non_migrating_members || []).find((candidate) => String(candidate.id) === String(context.memberId));
    return [member?.passport?.given_names, member?.passport?.family_name].filter(Boolean).join(" ").trim()
      || "Non-Migrating Member";
  }
  const main = profiles.find((candidate) => candidate?.relationship === "main_applicant") || profiles[0];
  return displayName(main, draft?.profiles_data?.[String(main?.id)]?.details || "")
    // Applications saved before profiles existed keep the main applicant's name in the details section.
    || [
      draft?.protection_main_applicant?.details,
      draft?.mainApplicant?.details,
      draft?.partner_main_applicant?.details,
      draft?.temporary_work_main_applicant?.details,
    ].map((details) => displayName(null, details || {})).find(Boolean)
    || "Main Applicant";
}

/** Names a page or question may use: {profileName}, {mainApplicantName}, {spouseName}, {sponsorName}. */
export function getQuestionnaireNameTokens(draft = {}, context = {}) {
  return {
    profileName: profilePresentation(draft, context),
    mainApplicantName: profilePresentation(draft, {}),
    spouseName: getQuestionnaireSpousePresentation(draft).name,
    sponsorName: [draft?.familySponsor?.details?.given_names, draft?.familySponsor?.details?.family_name].filter(Boolean).join(" ")
      || draft?.partner_sponsor_details?.given_names
      || "the sponsor",
  };
}

function replaceNameTokens(text, tokens) {
  if (typeof text !== "string" || !text.includes("{")) return text;
  return Object.entries(tokens).reduce((result, [token, value]) => result.replaceAll(`{${token}}`, value), text);
}

function resolvePageTitle(page, tokens) {
  const template = page.title === page.metadata?.originalTitle
    ? page.metadata?.titleTemplate
    : page.title;
  if (!template || !template.includes("{")) return page.title;
  return replaceNameTokens(template, tokens);
}

function resolveIntroBlocks(blocks, tokens) {
  if (!Array.isArray(blocks)) return blocks;
  let changed = false;
  const resolved = blocks.map((block) => {
    const next = {
      ...block,
      ...(typeof block?.text === "string" ? { text: replaceNameTokens(block.text, tokens) } : {}),
      ...(typeof block?.lead === "string" ? { lead: replaceNameTokens(block.lead, tokens) } : {}),
      ...(Array.isArray(block?.items) ? { items: block.items.map((item) => replaceNameTokens(item, tokens)) } : {}),
    };
    const same = next.text === block?.text && next.lead === block?.lead
      && (!Array.isArray(block?.items) || next.items.every((item, index) => item === block.items[index]));
    if (same) return block;
    changed = true;
    return next;
  });
  return changed ? resolved : blocks;
}

export function getQuestionnaireSpousePresentation(draft = {}) {
  const spouse = (Array.isArray(draft?.profiles) ? draft.profiles : []).find(isSpouseProfile);
  if (spouse) {
    const details = draft?.profiles_data?.[String(spouse.id)]?.details || {};
    return { exists: true, name: displayName(spouse, details) || "Spouse/Partner" };
  }

  const legacy = [
    draft?.temporary_work_spouse_details,
    draft?.protection_spouse_details,
    getNestedOrLiteral(draft, "spousePartner.details"),
    draft?.partner_spouse_details,
  ].find(hasValue);
  return legacy
    ? { exists: true, name: displayName(null, legacy) || "Spouse/Partner" }
    : { exists: false, name: "Spouse/Partner" };
}

function resolveQuestions(questions, spouse, tokens, age = null) {
  let changed = false;
  const resolved = [];

  (questions || []).forEach((question) => {
    if (question.metadata?.requiresSpouse && !spouse.exists) {
      changed = true;
      return;
    }

    // Only asked about someone known to be under 18 (the old child pages hid it when the age was unknown).
    if (question.metadata?.requiresUnder18 && !(age !== null && age < 18)) {
      changed = true;
      return;
    }

    let next = question;
    const template = question.label === question.metadata?.originalLabel
      ? question.metadata?.labelTemplate
      : question.label;
    if (template?.includes("{")) {
      const label = replaceNameTokens(template, tokens);
      if (label !== question.label) {
        next = { ...next, label };
        changed = true;
      }
    }

    if (Array.isArray(question.followUps)) {
      const followUps = resolveQuestions(question.followUps, spouse, tokens, age);
      if (followUps !== question.followUps) {
        next = { ...next, followUps };
        changed = true;
      }
    }

    if (Array.isArray(question.metadata?.fields)) {
      const fields = resolveQuestions(question.metadata.fields, spouse, tokens, age);
      if (fields !== question.metadata.fields) {
        next = { ...next, metadata: { ...next.metadata, fields } };
        changed = true;
      }
    }

    resolved.push(next);
  });

  return changed ? resolved : questions;
}

/** Apply display-only built-in metadata without changing storage identifiers. */
export function resolveQuestionnairePagePresentation(page, draft = {}, context = {}) {
  if (!page) return page;
  const tokens = getQuestionnaireNameTokens(draft, context);
  const questions = resolveQuestions(page.questions || [], getQuestionnaireSpousePresentation(draft), tokens, getQuestionnaireProfileAge(draft, context));
  const title = resolvePageTitle(page, tokens);
  const introBlocks = resolveIntroBlocks(page.introBlocks, tokens);
  return questions === page.questions && title === page.title && introBlocks === page.introBlocks
    ? page
    : { ...page, title, questions, ...(introBlocks === undefined ? {} : { introBlocks }) };
}

/** Return one heading position for each consecutive visible group. */
export function getQuestionnaireGroupHeadingIndexes(questions = [], values = {}) {
  const headings = new Map();
  let index = 0;

  while (index < questions.length) {
    const group = String(questions[index]?.metadata?.group || "").trim();
    if (!group) {
      index += 1;
      continue;
    }

    let end = index + 1;
    while (
      end < questions.length
      && String(questions[end]?.metadata?.group || "").trim() === group
    ) end += 1;

    const firstVisible = questions
      .slice(index, end)
      .findIndex((question) => evaluateVisibleIf(question.visibleIf, values));
    if (firstVisible >= 0) headings.set(index + firstVisible, group);
    index = end;
  }

  return headings;
}

export function getQuestionnaireCountryOptions(currentValue = "") {
  const values = [...COUNTRIES];
  const current = String(currentValue || "").trim();
  if (current && !values.includes(current)) values.push(current);
  return values.map((country) => ({ value: country, label: country }));
}
