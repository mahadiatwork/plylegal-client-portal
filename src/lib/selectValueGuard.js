/**
 * Radix Select (v2) dispatches a `change` event from its hidden native <select> whenever its
 * controlled `value` changes. If the matching <option> has not been registered yet (the
 * SelectItems mount one commit after the Select), the native select reads "" and Radix calls
 * `onValueChange("")`, wiping a value that was just restored by `form.reset()`.
 *
 * Users can never choose "" (Radix rejects empty item values), so an empty change while the
 * controlled value is non-empty is always that spurious event.
 */
export function isSpuriousEmptySelectChange(nextValue, currentValue) {
  return nextValue === "" && currentValue !== undefined && currentValue !== null && currentValue !== "";
}
