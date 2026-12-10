"use client";

import { createElement, useMemo } from "react";
import { useForm as useOriginalForm } from "react-hook-form";
import { filterRemovedQuestionnaireChildren, useQuestionnaireRemovalPolicy, useQuestionnaireRemovalContext } from "./QuestionnaireCopyContext";
import { createQuestionnaireRemovalPolicy, withRemovedQuestionDescriptors } from "@/lib/questionnaires/removals";
export * from "react-hook-form";

function inferFormScope(page, defaults) {
  const keys = Object.keys(defaults || {});
  if (!keys.length || !page) return "";
  const all = withRemovedQuestionDescriptors(page);
  const candidates = [{ scope: "", fields: all.questions }];
  function visit(questions, prefix = "") {
    for (const question of questions || []) {
      if (question.metadata?.fields) {
        const scope = `${prefix}${question.answerKey}`;
        candidates.push({ scope, fields: question.metadata.fields });
        visit(question.metadata.fields, `${scope}.`);
      }
    }
  }
  visit(all.questions);
  const score = ({ fields }) => keys.filter((key) => fields.some((field) => field.answerKey === key
    || Object.values(field.parts || {}).includes(key))).length;
  candidates.sort((a, b) => score(b) - score(a));
  return score(candidates[0]) > score(candidates[1] || { fields: [] }) ? candidates[0].scope : "";
}

/** Original form behaviour, excluding only admin-removed questions from validation/save. */
export function useForm(options = {}) {
  const { page, scope } = useQuestionnaireRemovalContext();
  const resolvedScope = scope || inferFormScope(page, options.defaultValues);
  const policy = useMemo(() => createQuestionnaireRemovalPolicy(page, resolvedScope), [page, resolvedScope]);
  const resolver = options.resolver;
  const form = useOriginalForm({ ...options, ...(resolver && policy.hasRemovals ? {
    resolver: async (values, context, config) => {
      const result = await resolver(values, context, config);
      const errors = policy.filterErrors(result.errors);
      return { errors, values: Object.keys(errors).length ? {} : Object.keys(result.errors || {}).length ? values : policy.preserveValues(values, result.values, true) };
    },
  } : {}) });
  return useMemo(() => {
    if (!policy.hasRemovals) return form;
    return {
      ...form,
      get formState() { return form.formState; },
      isQuestionRemoved: policy.isRemoved,
      register: (name, rules) => form.register(name, policy.isRemoved(name) ? { disabled: true } : rules),
      handleSubmit: (onValid, onInvalid) => form.handleSubmit((values, event) => onValid(policy.preserveValues(form.getValues(), values, true), event), onInvalid),
      watch: (names, defaults) => {
        if (typeof names === "string" && policy.isRemoved(names)) return policy.emptyValue(names);
        if (typeof names === "function") return form.watch((values, info) => names(policy.filterValues(values), info), defaults);
        const values = form.watch(names, defaults);
        return names === undefined ? policy.filterValues(values) : values;
      },
    };
  }, [form, policy]);
}

/** Keep legacy field groups together when a question is removed. */
export function QuestionnaireForm({ children, ...props }) {
  const removal = useQuestionnaireRemovalPolicy();
  return createElement("form", props, filterRemovedQuestionnaireChildren(children, removal));
}
