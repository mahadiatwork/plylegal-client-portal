// Removal is separate from renderer promotion. Legacy forms retain their existing
// controls and storage contracts; these records identify only questions removed by the admin.
const fieldsFor = (question) => question.type === "dateParts"
  ? Object.values(question.parts || Object.fromEntries(["day", "month", "year"].map((part) => [part, `${question.answerKey}_${part}`])))
  : question.answerKey ? [question.answerKey] : [];
const normalizePath = (path) => String(path || "").replace(/\[(\d+)\]/g, ".$1").split(".").filter((part) => !/^\d+$/.test(part)).join(".");
const copyKey = (text) => String(text || "").replace(/\s+/g, " ").replace(/\s*\*$/, "").trim().toLowerCase();

export const OTHER_FAMILY_STORAGE_FIELDS = {
  passport_family_name: "passport.family_name", passport_given_names: "passport.given_names", passport_sex: "passport.sex",
  passport_dob_day: "passport.dob_day", passport_dob_month: "passport.dob_month", passport_dob_year: "passport.dob_year",
  place_of_birth_town: "place_of_birth.town_city", place_of_birth_state: "place_of_birth.state_province", place_of_birth_country: "place_of_birth.country",
  contact_phone: "contact.phone", address_line_1: "address.line_1", address_line_2: "address.line_2",
  address_suburb: "address.suburb", address_state: "address.state", address_postcode: "address.postcode", address_country: "address.country",
  citizenship_has_other: "citizenship.has_other", citizenship_countries: "citizenship.countries",
};

export function hasQuestionnaireRemovals(page) {
  if (page?.metadata?.removedQuestions?.length || page?.metadata?.removedAnswerKeys?.length || page?.metadata?.removedFollowUps?.length) return true;
  return (page?.questions || []).some((question) => hasQuestionnaireRemovals({ ...question, questions: [...(question.followUps || []), ...(question.metadata?.fields || [])] }));
}

export function usesQuestionnaireDefinitionAnswers(page) {
  return Boolean(page && (page.metadata?.renderer !== "legacy" || hasQuestionnaireRemovals(page)));
}

/** The original descriptors also let the copy layer identify removed list dialogs. */
export function withRemovedQuestionDescriptors(page) {
  const expand = (items, removed = []) => [...(items || []), ...removed.filter((item) => !(items || []).some((current) => current.id === item.id))].map((question) => ({
    ...question,
    ...(question.followUps ? { followUps: expand(question.followUps, question.metadata?.removedFollowUps) } : {}),
    ...(question.metadata?.fields ? { metadata: { ...question.metadata, fields: expand(question.metadata.fields, question.metadata.removedQuestions) } } : {}),
  }));
  return { ...page, questions: expand(page?.questions, page?.metadata?.removedQuestions) };
}

export function createQuestionnaireRemovalPolicy(page, scope = "") {
  const removed = new Set();
  const kept = new Set();
  const labels = new Map();
  const emptyValues = new Map();
  function visit(items, prefix, isRemoved = false) {
    for (const question of items || []) {
      const names = fieldsFor(question);
      if (page?.metadata?.workflowPage === "profile" && question.answerKey === "date_of_birth") names.push("birth_day", "birth_month", "birth_year");
      if (page?.metadata?.adminCompositePage) {
        names.push(...names.map((name) => OTHER_FAMILY_STORAGE_FIELDS[name]).filter(Boolean));
        if (isRemoved && question.answerKey === "has_current_passport") names.push("passport");
      }
      const paths = [...new Set([question.answerKey, ...names].filter(Boolean))].map((key) => `${prefix}${key}`);
      paths.forEach((path) => (isRemoved ? removed : kept).add(path));
      if (isRemoved) {
        for (const label of [question.label, question.description, question.metadata?.originalLabel, question.metadata?.originalDisplayLabel, question.metadata?.originalDescription]) {
          if (label) labels.set(`${prefix}|${copyKey(label)}`, true);
        }
        paths.forEach((path) => emptyValues.set(path, question.type === "repeater" ? [] : ""));
      } else {
        for (const label of [question.label, question.metadata?.originalLabel, question.metadata?.originalDisplayLabel]) {
          if (label) labels.set(`${prefix}|${copyKey(label)}`, false);
        }
      }
      visit(question.metadata?.removedFollowUps, prefix, true);
      visit(question.followUps, prefix, isRemoved);
      const childPrefix = `${prefix}${question.answerKey}.`;
      visit(question.metadata?.removedQuestions, childPrefix, true);
      visit(question.metadata?.fields, childPrefix, isRemoved);
    }
  }
  visit(page?.metadata?.removedQuestions, "", true);
  visit(page?.questions, "");
  for (const key of kept) removed.delete(key);
  const prefix = scope ? `${normalizePath(scope)}.` : "";
  const pathFor = (name) => {
    const value = normalizePath(name);
    return prefix && value !== normalizePath(scope) && !value.startsWith(prefix) ? `${prefix}${value}` : value;
  };
  const matches = (path) => [...removed].some((key) => path === key || path.startsWith(`${key}.`));
  const isRemoved = (name) => {
    if (!name) return false;
    const identifier = String(name).replace(/^(?:input|select|radio|checkbox|textarea)-/, "").replace(/-/g, "_");
    return [name, identifier, identifier.replace(/_(?:yes|no|true|false)$/, "")].some((key) => matches(pathFor(key)));
  };
  const isRemovedLabel = (label) => labels.get(`${prefix}|${copyKey(label)}`) === true;
  const filterValues = (value, at = prefix.replace(/\.$/, "")) => {
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).filter(([key]) => !matches(at ? `${at}.${key}` : key)));
  };
  // Use alignArrays only when comparing a resolver's input/output, or the same
  // popup row. Never align old persisted rows by index after a user deletes a row.
  const preserveValues = (existing, candidate, alignArrays = false, at = prefix.replace(/\.$/, "")) => {
    if (Array.isArray(candidate)) return alignArrays ? candidate.map((row, index) => preserveValues(existing?.[index], row, true, at)) : candidate;
    if (!candidate || typeof candidate !== "object") return candidate;
    const result = { ...candidate };
    for (const key of new Set([...Object.keys(existing || {}), ...Object.keys(candidate)])) {
      const path = at ? `${at}.${key}` : key;
      if (matches(path)) {
        if (existing && Object.hasOwn(existing, key)) result[key] = existing[key];
        else delete result[key];
      } else if (candidate[key] && typeof candidate[key] === "object") result[key] = preserveValues(existing?.[key], candidate[key], alignArrays, path);
    }
    return result;
  };
  const filterErrors = (errors, at = prefix.replace(/\.$/, "")) => {
    if (!errors || typeof errors !== "object" || errors.type || errors.message) return errors;
    const entries = Object.entries(errors).flatMap(([key, value]) => {
      const path = /^\d+$/.test(key) ? at : at ? `${at}.${key}` : key;
      if (matches(path)) return [];
      const next = filterErrors(value, path);
      return next && Object.keys(next).length ? [[key, next]] : [];
    });
    return Object.fromEntries(entries);
  };
  return { isRemoved, isRemovedLabel, filterValues, filterErrors, preserveValues,
    emptyValue: (name) => emptyValues.get(pathFor(name)) ?? "",
    hasRemovals: removed.size > 0,
  };
}

let activeRemovalPage = null;
export function setActiveQuestionnaireRemovalPage(page) { activeRemovalPage = page; }
export function getActiveQuestionnaireRemovalPage() { return activeRemovalPage; }
