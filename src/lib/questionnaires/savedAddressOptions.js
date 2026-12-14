/**
 * Choices for "Choose an address already entered": the addresses saved on the Addresses page,
 * worded the way the old Future Addresses pages did, plus "Enter New Address" (value "none").
 * Also fills the table's one-line address when a Future Address row is saved.
 */

function isRecord(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function savedAddresses(draft = {}) {
  const lists = [draft?.protection_addresses?.main_applicant_addresses, draft?.partner_addresses?.address_history];
  return (lists.find((list) => Array.isArray(list) && list.length) || []).filter(isRecord);
}

function savedAddressLabel(address, index) {
  const line1 = address.address_line1 ?? address.address1 ?? "";
  const line2 = address.address_line2 ?? address.address2 ?? "";
  if (!line1 && !address.suburb) return `Address ${index + 1}`;
  return `${line1}${line2 ? `, ${line2}` : ""}, ${address.suburb || ""}, ${address.state || ""} ${address.postcode || ""}, ${address.country || ""}`.trim();
}

export function getQuestionnaireSavedAddressOptions(draft = {}) {
  return [
    { value: "none", label: "Enter New Address" },
    ...savedAddresses(draft).map((address, index) => ({ value: `address_${index}`, label: savedAddressLabel(address, index) })),
  ];
}

const NEW_ADDRESS_FIELDS = ["address_line1", "address_line2", "city", "state", "postcode"];

/** Fields marked metadata.deriveFrom "addressDisplay" get the one-line address; picking a saved address clears the typed one. */
export function deriveQuestionnaireRowValues(fields = [], row = {}, optionSources = {}) {
  const target = fields.find((field) => field?.metadata?.deriveFrom === "addressDisplay");
  if (!target) return row;
  const next = { ...row };
  const chosen = row.selected_address;
  let display = "";
  if (chosen && chosen !== "none") {
    display = (optionSources.savedAddresses || []).find((option) => option.value === chosen)?.label || "";
    NEW_ADDRESS_FIELDS.forEach((key) => { if (key in next) next[key] = ""; });
  } else if (row.address_line1) {
    display = `${row.address_line1 || ""}${row.address_line2 ? `, ${row.address_line2}` : ""}, ${row.city || ""}, ${row.state || ""} ${row.postcode || ""}`.trim();
  }
  next[target.answerKey] = display;
  return next;
}
