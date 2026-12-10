"use client";

import { Children, cloneElement, createContext, isValidElement, useCallback, useContext, useEffect, useMemo } from "react";
import { createLegacyQuestionnaireCopy, resolveLegacyQuestionnaireRepeaterPath, translateLegacyQuestionnaireCopy } from "@/lib/questionnaires/legacyCopy";
import { createQuestionnaireRemovalPolicy, getActiveQuestionnaireRemovalPage, hasQuestionnaireRemovals, setActiveQuestionnaireRemovalPage, withRemovedQuestionDescriptors } from "@/lib/questionnaires/removals";

const QuestionnaireCopyContext = createContext(null);
const QuestionnaireCopyFieldContext = createContext(null);
const QuestionnaireRemovalPageContext = createContext(null);

export function QuestionnaireCopyProvider({ children, page }) {
  const copy = useMemo(() => createLegacyQuestionnaireCopy(withRemovedQuestionDescriptors(page)), [page]);
  useEffect(() => {
    if (!hasQuestionnaireRemovals(page)) return;
    setActiveQuestionnaireRemovalPage(page);
    return () => { if (getActiveQuestionnaireRemovalPage() === page) setActiveQuestionnaireRemovalPage(null); };
  }, [page]);
  return <QuestionnaireRemovalPageContext.Provider value={page}><QuestionnaireCopyContext.Provider value={copy}>{children}</QuestionnaireCopyContext.Provider></QuestionnaireRemovalPageContext.Provider>;
}

export function useQuestionnaireRemovalContext() {
  return { page: useContext(QuestionnaireRemovalPageContext), scope: useContext(QuestionnaireCopyFieldContext) };
}

export function useQuestionnaireRemovalPolicy() {
  const { page, scope } = useQuestionnaireRemovalContext();
  return useMemo(() => createQuestionnaireRemovalPolicy(page, scope), [page, scope]);
}

/** Prune the same JSX field groups the legacy forms already render. No DOM mutation. */
export function filterRemovedQuestionnaireChildren(children, policy) {
  if (!policy.hasRemovals) return children;
  function visit(child) {
    if (!isValidElement(child)) return { child, removed: 0, kept: 0 };
    const props = child.props;
    const name = props.fieldName || props.name || props.htmlFor || props.id || props["data-testid"];
    const isLabel = child.type === "label" || /Label|QuestionnaireCopyText/.test(child.type?.displayName || child.type?.name || "");
    const labelText = isLabel && props.kind !== "title" ? Children.toArray(props.children).filter((item) => typeof item === "string").join("") : null;
    const label = typeof props.label === "string" ? props.label
      : labelText;
    if (policy.isRemoved(name) || (label && policy.isRemovedLabel(label))) return { child: null, removed: 1, kept: 0, removedLabel: isLabel };
    const nested = Children.toArray(props.children).map(visit);
    const removed = nested.reduce((count, item) => count + item.removed, 0);
    const ownControl = !removed && Boolean(props.name || props.control || props.onClick || props.onNext || props.onSave || props.onCheckedChange || props.onValueChange);
    const kept = (ownControl ? 1 : 0) + nested.reduce((count, item) => count + item.kept, 0);
    if (removed && child.type !== "form" && (!kept || nested.some((item) => item.removedLabel))) return { child: null, removed, kept: 0 };
    return { child: removed ? cloneElement(child, {}, nested.map((item) => item.child)) : child, removed, kept };
  }
  return Children.map(children, (child) => visit(child).child);
}

export function QuestionnaireCopyFieldScope({ children, fieldName }) {
  const parentFieldName = useContext(QuestionnaireCopyFieldContext);
  const path = fieldName || parentFieldName;
  return <QuestionnaireCopyFieldContext.Provider value={path}>{children}</QuestionnaireCopyFieldContext.Provider>;
}

function scopedFieldName(scope, fieldName) {
  if (!scope) return fieldName;
  if (!fieldName) return scope;
  const value = String(fieldName);
  if (value === scope || value.startsWith(`${scope}.`)) return value;
  return `${scope}.${value}`;
}

export function useQuestionnaireCopy(kind = "all", fieldName = null) {
  const copy = useContext(QuestionnaireCopyContext);
  const scope = useContext(QuestionnaireCopyFieldContext);
  const path = scopedFieldName(scope, fieldName);
  return useCallback((value) => copy ? translateLegacyQuestionnaireCopy(value, copy, kind, path) : value, [copy, kind, path]);
}

export function useQuestionnaireRepeaterFieldName(hints) {
  const copy = useContext(QuestionnaireCopyContext);
  const { fieldName, testIdPrefix, addButtonText, emptyMessage, dialogTitle, columns } = hints;
  return useMemo(() => resolveLegacyQuestionnaireRepeaterPath(copy, {
    fieldName,
    testIdPrefix,
    addButtonText,
    emptyMessage,
    dialogTitle,
    columns,
  }), [addButtonText, columns, copy, dialogTitle, emptyMessage, fieldName, testIdPrefix]);
}

/** Keep controls, refs and handlers intact while translating rendered React text. */
export function translateQuestionnaireChildren(children, translate) {
  const textNodes = Children.toArray(children);
  if (textNodes.length > 0 && textNodes.every((child) => typeof child === "string" || typeof child === "number")) {
    const original = textNodes.join("");
    const edited = translate(original);
    if (edited !== original) return edited;
  }
  return Children.map(children, (child) => {
    if (typeof child === "string") return translate(child);
    if (isValidElement(child) && child.props.children !== undefined) {
      return cloneElement(child, {}, translateQuestionnaireChildren(child.props.children, translate));
    }
    return child;
  });
}

export function QuestionnaireCopyText({ as: Component = "span", kind = "labels", fieldName = null, children, ...props }) {
  const translate = useQuestionnaireCopy(kind, fieldName);
  const removal = useQuestionnaireRemovalPolicy();
  if (removal.isRemoved(fieldName) || (kind === "labels" && typeof children === "string" && removal.isRemovedLabel(children))) return null;
  return <Component {...props}>{translateQuestionnaireChildren(children, translate)}</Component>;
}
