import { evaluateVisibleIf } from "./validation.js";

/**
 * Answer choices may carry their own visibleIf. The choice is offered only when its conditions
 * match the answers given so far; `values` combines the page's answers with the row being edited.
 */
export function filterQuestionnaireOptions(options, values = {}) {
  if (!Array.isArray(options)) return options;
  return options.filter((option) => !Array.isArray(option?.visibleIf) || evaluateVisibleIf(option.visibleIf, values));
}

export function hasConditionalOptions(options) {
  return Array.isArray(options) && options.some((option) => Array.isArray(option?.visibleIf) && option.visibleIf.length > 0);
}
