"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useSnapshot } from "valtio";
import { previewRuntime } from "@/lib/questionnairePreview/runtime";
import { getRemoteQuestionnaireDefinitionStrict } from "@/lib/questionnaires";
import { withQuestionnaireLoadTimeout } from "@/lib/questionnaires/remoteLoading";
import { QuestionnaireDefinitionContent } from "@/components/questionnaire/QuestionnaireDefinitionContent";
import { readLocalQuestionnaireDefinitionOverride } from "@/lib/questionnaires/localOverride";

const ActiveQuestionnaireDefinitionContext = createContext({
  definition: null,
  /** True once the definition lookup has finished (found or not), so routes only guessable from it can wait. */
  resolved: false,
  replaceDefinition: () => {},
});

export function useActiveQuestionnaireDefinition() {
  return useContext(ActiveQuestionnaireDefinitionContext).definition;
}

export function useActiveQuestionnaireDefinitionResolved() {
  return useContext(ActiveQuestionnaireDefinitionContext).resolved;
}

export function useActiveQuestionnaireDefinitionController() {
  return useContext(ActiveQuestionnaireDefinitionContext);
}

export function DynamicQuestionnaireOverride({
  children,
  ready = true,
  route,
  visaContext = null,
  visaType,
  onDefinitionChange,
}) {
  const remoteDefinitionsEnabled = process.env.NEXT_PUBLIC_DATABASE_TYPE === "firebase";
  const previewSnap = useSnapshot(previewRuntime);
  const previewActive = previewSnap.active;
  const audienceKey = `${visaType || ""}|${visaContext || ""}`;
  const [resolved, setResolved] = useState({ key: null, definition: null, status: "idle" });
  const [retryAttempt, setRetryAttempt] = useState(0);
  const [localOverride, setLocalOverride] = useState({ key: null, definition: null });

  // Local/e2e parity testing only; the reader is inert when Firebase is configured.
  useEffect(() => {
    if (previewActive || remoteDefinitionsEnabled || !visaType) return;
    setLocalOverride({
      key: audienceKey,
      definition: readLocalQuestionnaireDefinitionOverride({ visaType, visaContext }),
    });
  }, [audienceKey, previewActive, remoteDefinitionsEnabled, visaContext, visaType]);

  const replaceDefinition = useCallback((definition) => {
    setResolved({ key: audienceKey, definition, status: "ready" });
  }, [audienceKey]);

  useEffect(() => {
    let cancelled = false;

    if (previewActive || !remoteDefinitionsEnabled || !ready || !visaType) {
      return () => {
        cancelled = true;
      };
    }

    setResolved({ key: audienceKey, definition: null, status: "loading" });
    withQuestionnaireLoadTimeout(() => getRemoteQuestionnaireDefinitionStrict({ visaContext, visaType }))
      .then((definition) => {
        if (!cancelled) setResolved({ key: audienceKey, definition, status: "ready" });
      })
      .catch((error) => {
        console.warn("Could not resolve a remote questionnaire page.", error);
        if (!cancelled) setResolved({ key: audienceKey, definition: null, status: "error", errorCode: error?.code });
      });

    return () => {
      cancelled = true;
    };
  }, [audienceKey, previewActive, ready, remoteDefinitionsEnabled, retryAttempt, visaContext, visaType]);

  // The admin preview streams the builder's in-memory definition; it must win over both the
  // published definition and the local-development override.
  const activeDefinition = previewActive
    ? previewSnap.definition
    : remoteDefinitionsEnabled && resolved.key === audienceKey
      ? resolved.definition
      : !remoteDefinitionsEnabled && localOverride.key === audienceKey
        ? localOverride.definition
        : null;
  const definitionResolved = previewActive
    ? Boolean(previewSnap.definition)
    : remoteDefinitionsEnabled
      ? resolved.key === audienceKey && resolved.status !== "loading"
      : localOverride.key === audienceKey;
  const contextValue = useMemo(() => ({
    definition: activeDefinition,
    resolved: definitionResolved,
    replaceDefinition,
  }), [activeDefinition, definitionResolved, replaceDefinition]);

  useEffect(() => {
    if (onDefinitionChange) onDefinitionChange(activeDefinition);
  }, [activeDefinition, onDefinitionChange]);

  return (
    <ActiveQuestionnaireDefinitionContext.Provider value={contextValue}>
      <QuestionnaireDefinitionContent
        definition={activeDefinition}
        errorCode={resolved.errorCode}
        hasLoadError={!previewActive && remoteDefinitionsEnabled && resolved.key === audienceKey && resolved.status === "error"}
        loading={previewActive
          ? !previewSnap.definition
          : remoteDefinitionsEnabled && (!ready || (visaType && (resolved.key !== audienceKey || resolved.status === "loading")))}
        onRetry={() => setRetryAttempt((attempt) => attempt + 1)}
        previewMode={previewActive}
        previewNonce={previewSnap.resetNonce}
        route={route}
      >
        {children}
      </QuestionnaireDefinitionContent>
    </ActiveQuestionnaireDefinitionContext.Provider>
  );
}
