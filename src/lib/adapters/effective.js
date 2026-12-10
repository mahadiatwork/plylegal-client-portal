import { getAdapter } from "./factory";
import { getPreviewAdapter, isPreviewSessionActive } from "@/lib/questionnairePreview/runtime";

/**
 * Everything that persists goes through this proxy. While a questionnaire preview is active it
 * resolves to the in-memory preview adapter; otherwise to the normal configured adapter.
 *
 * Returning a proxy (rather than a snapshot) matters because modules import their adapter once
 * but a preview can be activated at any time afterwards.
 */
export function createEffectiveAdapterProxy() {
  const real = getAdapter();
  return new Proxy({}, {
    get(_target, property) {
      const adapter = isPreviewSessionActive() ? getPreviewAdapter() : real;
      const value = adapter?.[property];
      return typeof value === "function" ? value.bind(adapter) : value;
    },
    has(_target, property) {
      const adapter = isPreviewSessionActive() ? getPreviewAdapter() : real;
      return property in adapter;
    },
  });
}

export function getEffectiveAdapter() {
  return isPreviewSessionActive() ? getPreviewAdapter() : getAdapter();
}
