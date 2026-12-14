import { COUNTRY_CODES } from "../../reuseable/countryCodes.js";

/** Phone country code choices, stored as the label shown (for example "Australia (61)"), as the old pages did. */
export function getQuestionnaireCountryCodeOptions() {
  return COUNTRY_CODES.map((country) => ({ value: country.label, label: country.label }));
}
