/** Table cell formatting for definition-driven repeaters (metadata.presentation.columns[].format). */

function dateBase(key) {
  return String(key || "").replace(/_(day|month|year)$/, "");
}

function groupedDate(row, key) {
  const base = dateBase(key);
  return [row?.[`${base}_day`], row?.[`${base}_month`], row?.[`${base}_year`]]
    .filter((part) => part !== undefined && part !== null && String(part).trim() !== "")
    .join(" ");
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// "March 5, 1990"; the month may be stored as a number or by name. Rows saved as one text "dob" are shown as written.
function monthDayYear(row, key) {
  const base = dateBase(key);
  const day = row?.[`${base}_day`];
  const month = row?.[`${base}_month`];
  const year = row?.[`${base}_year`];
  if (day && month && year) {
    const monthName = /^\d+$/.test(String(month)) ? MONTH_NAMES[Number(month) - 1] || month : month;
    return `${monthName} ${day}, ${year}`;
  }
  return row?.dob || "";
}

function optionLabel(fields, key, value) {
  const field = (fields || []).find((candidate) => candidate.answerKey === key);
  const option = (field?.options || []).find((candidate) => candidate.value === value);
  return option?.label ?? value;
}

// Formats mirror the hand-written legacy tables, e.g. "1 January 2020" and "Ongoing".
export function formatQuestionnaireColumnValue(row, column, { fields = [], optionSources = {}, rowIndex } = {}) {
  const value = row?.[column.key];
  switch (column.format) {
    case "groupedDate":
    case "protectionDate":
      return groupedDate(row, column.key);
    case "groupedDateOrOngoing":
    case "protectionDateOrOngoing":
      return groupedDate(row, column.key) || "Ongoing";
    case "yearFromDateParts":
      return row?.[`${dateBase(column.key)}_year`] ?? "";
    case "fullName": {
      const name = [row?.given_names, row?.family_name]
        .filter((part) => part !== undefined && part !== null && String(part).trim() !== "")
        .join(" ");
      // Older rows kept the whole name in one "name" answer.
      return name || row?.name || "";
    }
    case "visaDecisionDate": {
      // The date that matters for a visa: when it was cancelled, otherwise decided, otherwise granted ("5 Mar 2020").
      const short = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const pick = row?.visa_cancelled === "yes" && row?.cancellation_decision_date_day ? "cancellation_decision_date"
        : row?.decision_date_day ? "decision_date"
          : row?.date_granted_day ? "date_granted" : "";
      if (!pick) return "-";
      const [day, month, year] = ["day", "month", "year"].map((part) => row[`${pick}_${part}`]);
      if (!day || !month || !year) return "-";
      const monthName = /^\d+$/.test(String(month)) ? short[Number(month) - 1] || month : String(month).slice(0, 3);
      return `${day} ${monthName} ${year}`;
    }
    case "shortDate":
    case "shortDateOrOngoing": {
      // "5 Mar 2020"; blank dates show "-", or "Ongoing" for an end date.
      const short = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const base = dateBase(column.key);
      const [day, month, year] = ["day", "month", "year"].map((part) => row?.[`${base}_${part}`]);
      if (!day || !month || !year) return column.format === "shortDateOrOngoing" ? "Ongoing" : "-";
      const monthName = /^\d+$/.test(String(month)) ? short[Number(month) - 1] || month : String(month).slice(0, 3);
      return `${day} ${monthName} ${year}`;
    }
    case "addressLine":
      // Street, line 2, suburb, state, postcode and country on one line (either row naming style).
      return [row?.address_line1 ?? row?.address1, row?.address_line2 ?? row?.address2, row?.suburb, row?.state, row?.postcode, row?.country]
        .filter((part) => part !== undefined && part !== null && String(part).trim() !== "")
        .join(", ");
    case "travelRoute": {
      // "City, Country -> City, Country" (either side may be missing).
      const from = [row?.departure_city, row?.departure_country].filter(Boolean).join(", ");
      const to = [row?.arrival_city, row?.arrival_country].filter(Boolean).join(", ");
      return from && to ? `${from} \u2192 ${to}` : from || to || "-";
    }
    case "slashDate": {
      // "5/3/2026"; missing parts show "?" and a blank date shows "-".
      const base = dateBase(column.key);
      const [day, month, year] = ["day", "month", "year"].map((part) => row?.[`${base}_${part}`]);
      if (!day && !month && !year) return "-";
      return `${day || "?"}/${month || "?"}/${year || "?"}`;
    }
    case "applicantDob": {
      // The chosen applicant's date of birth ("5 March 1990"), looked up from the applicant list.
      const match = (optionSources.applicants || []).find((option) => option.value === row?.applicant_name);
      return match?.dob || "";
    }
    case "rowNumber":
      // Position in the list (1, 2, 3...), e.g. language preference order.
      return rowIndex >= 0 ? rowIndex + 1 : row?.preference_order ?? "";
    case "yesNoBoolean":
      return value === true || value === "yes" ? "Yes" : "No";
    case "dashIfEmpty":
      return value || "-";
    case "monthDayYear":
      return monthDayYear(row, column.key);
    case "monthDayYearOrOngoing":
      // Date as "March 5, 1990", or "Ongoing" when there is no date (previous relationship ceased date).
      return monthDayYear(row, column.key) || "Ongoing";
    case "sponsoredPersonName": {
      // A person picked from the application's people (shown by name), otherwise the name that was typed in.
      const chosen = row?.selected_person
        ? (optionSources.sponsoredPeople || []).find((option) => option.value === row.selected_person)
        : null;
      if (chosen) return chosen.name || chosen.label;
      return [row?.given_names, row?.family_name].filter((part) => part !== undefined && part !== null && String(part).trim() !== "").join(" ");
    }
    case "relationshipPair": {
      // "Friend / Cousin": the witness's relationship to the main applicant and to the spouse/partner.
      const toMain = row?.relationship_to_main_applicant || "";
      const toSpouse = row?.relationship_to_spouse || "";
      return toMain && toSpouse ? `${toMain} / ${toSpouse}` : toMain || toSpouse;
    }
    case "yesNoLabel":
      return value === "yes" ? "Yes" : value === "no" ? "No" : value ?? "";
    case "applicantNames": {
      const names = new Map((optionSources.applicantIds || []).map((option) => [String(option.value), option.label]));
      const list = Array.isArray(value) ? value : value ? [value] : [];
      return list.map((entry) => names.get(String(entry)) || String(entry).replace(/^legacy_name:/, "")).join(", ");
    }
    case "commaSeparatedLabels":
      return (Array.isArray(value) ? value : value ? [value] : []).map((entry) => optionLabel(fields, column.key, entry)).join(", ");
    default:
      if (Array.isArray(value)) return value.join(", ");
      if (value && typeof value === "object") return "";
      return optionLabel(fields, column.key, value) ?? "";
  }
}
