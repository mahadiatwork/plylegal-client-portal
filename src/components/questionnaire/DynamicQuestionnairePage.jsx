"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { useSnapshot } from "valtio";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FormNavigation } from "@/components/FormNavigation";
import { useNavigationLoading } from "@/components/NavigationLoadingProvider";
import { QuestionRenderer } from "@/components/questionnaire/QuestionRenderer";
import { QuestionnaireCrmImportCard } from "@/components/questionnaire/QuestionnaireCrmImportCard";
import { draftStore } from "@/stores/draftStore";
import { useToast } from "@/hooks/use-toast";
import { getApplicationIdFromSearchParams, getProfileIdFromSearchParams } from "@/lib/intakeQueryParams";
import {
  getApplicationIdFromPathname,
  getInternalIntakeHref,
  getNextRoute,
  getPreviousRoute,
  getVisaTypeFromPath,
} from "@/lib/routes";
import { getLocalQuestionnaireDefinition, getQuestionnairePage } from "@/lib/questionnaires";
import { resolveQuestionnairePagePresentation } from "@/lib/questionnaires/presentation";
import { getQuestionnairePassportOptions } from "@/lib/questionnaires/passportOptions";
import { getQuestionnaireSavedAddressOptions } from "@/lib/questionnaires/savedAddressOptions";
import { getQuestionnaireCountryCodeOptions } from "@/lib/questionnaires/countryCodeOptions";
import { getQuestionnaireSponsorNameOptions } from "@/lib/questionnaires/sponsorNameOptions";
import { getQuestionnaireSponsoredPersonOptions } from "@/lib/questionnaires/sponsoredPersonOptions";
import { withQuestionnaireLoadTimeout } from "@/lib/questionnaires/remoteLoading";
import {
  getQuestionnaireCompletionKey,
  getQuestionnaireCompletionStamp,
  getQuestionnaireApplicantIdOptions,
  getQuestionnaireDatePartNames,
  getQuestionnaireNonMigratingMemberUpdates,
  getQuestionnairePageAnswerLayout,
  applyQuestionnairePagePrefill,
  preserveUnmanagedAnswers,
  preserveRemovedQuestionnaireAnswers,
  questionnairePageOwnsSection,
  getQuestionnairePageSavedValues,
  getQuestionnairePageStorageTarget,
  getQuestionnairePageStorageValues,
  getQuestionnairePageValidationIssues,
  sanitizeQuestionnairePageValues,
} from "@/lib/questionnaires/answers";

function getNestedDraftValue(draft, path) {
  return String(path || "").split(".").filter(Boolean).reduce((value, key) => value?.[key], draft);
}

function getQuestionsFlat(questions = []) {
  return questions.flatMap((question) => [
    question,
    ...getQuestionsFlat(question.followUps || []),
  ]);
}

function getQuestionDefaultValue(question) {
  if (question.defaultValue !== undefined) return question.defaultValue;
  if (question.type === "checkbox") return false;
  if (question.type === "repeater") return question.metadata?.collection === "object" ? {} : [];
  return "";
}

function getDefaultValues(questions = []) {
  return getQuestionsFlat(questions).reduce((defaults, question) => {
    if (question.type === "dateParts") {
      Object.values(getQuestionnaireDatePartNames(question)).forEach((partName) => {
        defaults[partName] = "";
      });
    } else if (question.answerKey) {
      defaults[question.answerKey] = getQuestionDefaultValue(question);
    }
    return defaults;
  }, {});
}

function validateVisibleRequiredQuestions({ form, page, values, draft }) {
  form.clearErrors();
  const issues = getQuestionnairePageValidationIssues(page, values, { draft });
  issues.forEach(({ fieldName, message }) => {
    form.setError(fieldName, { type: "required", message });
  });
  return issues.length === 0;
}

function renderIntroBlock(block, index) {
  if (block.type === "list") {
    return (
      <div key={index} className="space-y-2">
        {block.lead && <p className="whitespace-pre-line">{block.lead}</p>}
        <ul className="list-disc pl-5 space-y-1">
          {(block.items || []).map((item) => (
            <li key={item} className="whitespace-pre-line">{item}</li>
          ))}
        </ul>
      </div>
    );
  }

  return <p key={index} className="whitespace-pre-line">{block.text}</p>;
}

const BIRTH_MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// "5 March 1990" from a profile's saved birth day / month / year ("" when any part is missing).
function formatProfileBirthDate(profile) {
  const day = profile?.birth_day;
  const rawMonth = profile?.birth_month;
  const year = profile?.birth_year;
  if (!day || !rawMonth || !year) return "";
  const month = /^\d+$/.test(String(rawMonth)) ? BIRTH_MONTH_NAMES[Number(rawMonth) - 1] || rawMonth : rawMonth;
  return `${Number(day) || day} ${month} ${year}`;
}

function getApplicantOptions(draft) {
  const profiles = draft?.profiles || [];
  if (profiles.length > 0) {
    return profiles.map((profile) => {
      const name = [profile.given_names, profile.family_name].filter(Boolean).join(" ").trim();
      return {
        value: name || "Unnamed Applicant",
        label: name || "Unnamed Applicant",
        dob: formatProfileBirthDate(profile),
      };
    });
  }

  const options = [];
  const main = draft?.temporary_work_details;
  if (main) {
    const name = [main.given_names, main.family_name].filter(Boolean).join(" ").trim();
    if (name) options.push({ value: name, label: name });
  }
  const spouse = draft?.temporary_work_spouse_details;
  if (spouse) {
    const name = [spouse.given_names, spouse.family_name].filter(Boolean).join(" ").trim();
    if (name) options.push({ value: name, label: name });
  }
  const children = draft?.temporary_work_children?.children || [];
  children.forEach((child) => {
    const name = [child.given_names, child.family_name].filter(Boolean).join(" ").trim();
    if (name) options.push({ value: name, label: name });
  });

  return options.length ? options : [{ value: "Main Applicant", label: "Main Applicant" }];
}

function inferProfileId(route, draft, requestedProfileId = null) {
  const childId = String(route || "").match(/\/children\/([^/]+)\//)?.[1];
  if (childId) {
    return (draft?.profiles || []).some(
      (profile) => String(profile.id) === childId && profile.relationship === "child"
    ) ? childId : null;
  }

  const relationship = String(route || "").includes("/main-applicant/")
    ? "main_applicant"
    : String(route || "").includes("/spouse-partner/")
      ? "spouse"
      : null;
  if (!relationship) return null;
  if (requestedProfileId) {
    const requestedProfile = (draft?.profiles || []).find(
      (profile) => String(profile.id) === String(requestedProfileId)
    );
    if (requestedProfile?.relationship === relationship) return requestedProfile.id;
  }
  return (draft?.profiles || []).find((profile) => profile.relationship === relationship)?.id || null;
}

function inferNonMigratingMemberId(route, draft) {
  const memberId = String(route || "").match(/\/non-migrating\/([^/]+)\//)?.[1];
  if (!memberId || memberId === "member-profile") return null;
  return (draft?.non_migrating_members || []).some(
    (member) => String(member.id) === memberId,
  ) ? memberId : null;
}

export function DynamicQuestionnairePage({
  definitionId,
  definitionRevision,
  pageDefinition: providedPageDefinition,
  previewMode = false,
  repeaterRegistry = {},
  route,
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const draftSnap = useSnapshot(draftStore);
  const { toast } = useToast();
  const { startNavigation } = useNavigationLoading();

  const [pageDefinition, setPageDefinition] = useState(providedPageDefinition || null);
  const [isLoadingDefinition, setIsLoadingDefinition] = useState(!providedPageDefinition);
  const [isSaving, setIsSaving] = useState(false);

  const internalRoute = route || getInternalIntakeHref(pathname).split("?")[0];
  const visaType = getVisaTypeFromPath(pathname);
  const appId = getApplicationIdFromSearchParams(searchParams) || getApplicationIdFromPathname(pathname);
  const profileId = getProfileIdFromSearchParams(searchParams);
  const resolvedProfileId = inferProfileId(internalRoute, draftSnap.draft, profileId);
  const nonMigratingMemberId = inferNonMigratingMemberId(internalRoute, draftSnap.draft);
  const hasManagedDefinition = Boolean(definitionId) && Number.isInteger(definitionRevision);

  useEffect(() => {
    if (appId && appId !== draftSnap.currentApplicationId) {
      draftStore.setApplicationId(appId);
      draftStore.loadDraft(appId);
    }
  }, [appId, draftSnap.currentApplicationId]);

  useEffect(() => {
    if (!pageDefinition?.id) return;
    draftStore.setQuestionnaireCrmSyncContext({
      pageId: pageDefinition.id,
      profileId: resolvedProfileId || nonMigratingMemberId || null,
    });
  }, [nonMigratingMemberId, pageDefinition?.id, resolvedProfileId]);

  useEffect(() => {
    let cancelled = false;

    async function loadPageDefinition() {
      if (providedPageDefinition) {
        setPageDefinition(providedPageDefinition);
        setIsLoadingDefinition(false);
        return;
      }

      // This direct-render path is also the shipped Character page fallback.
      // An already failed optional definition read must not trigger another
      // remote read before its bundled questionnaire becomes available.
      const bundledDefinition = getLocalQuestionnaireDefinition({ definitionId, visaType, visaContext: draftSnap.visaContext });
      const bundledPage = bundledDefinition?.pages.find((page) => page.route === internalRoute);
      if (bundledPage) {
        setPageDefinition(bundledPage);
        setIsLoadingDefinition(false);
        return;
      }

      setIsLoadingDefinition(true);
      const loadedPage = await withQuestionnaireLoadTimeout(() => getQuestionnairePage({
        definitionId,
        route: internalRoute,
        visaType,
        visaContext: draftSnap.visaContext,
      })).catch(() => null);

      if (!cancelled) {
        setPageDefinition(loadedPage);
        setIsLoadingDefinition(false);
      }
    }

    loadPageDefinition();

    return () => {
      cancelled = true;
    };
  }, [definitionId, draftSnap.visaContext, internalRoute, providedPageDefinition, visaType]);

  const presentationPageDefinition = useMemo(
    () => resolveQuestionnairePagePresentation(pageDefinition, draftSnap.draft, {
      profileId: resolvedProfileId,
      memberId: nonMigratingMemberId,
    }),
    [draftSnap.draft, nonMigratingMemberId, pageDefinition, resolvedProfileId]
  );

  const defaultValues = useMemo(
    () => getDefaultValues(presentationPageDefinition?.questions || []),
    [presentationPageDefinition]
  );

  const form = useForm({
    defaultValues,
  });
  // RHF requires a dirtyFields subscription for reset({ keepDirtyValues: true }).
  // Preview edits update the schema without committing the sample answers.
  void form.formState.dirtyFields;
  const previousAnswerTarget = useRef(null);

  const storageTarget = useMemo(
    () => getQuestionnairePageStorageTarget(
      pageDefinition,
      resolvedProfileId,
      nonMigratingMemberId
    ),
    [nonMigratingMemberId, pageDefinition, resolvedProfileId]
  );

  const sectionData = useMemo(() => {
    if (!pageDefinition) return {};
    return applyQuestionnairePagePrefill(
      pageDefinition,
      getQuestionnairePageSavedValues(
        draftSnap.draft,
        pageDefinition,
        resolvedProfileId,
        nonMigratingMemberId
      ),
      { draft: draftSnap.draft, profileId: resolvedProfileId }
    );
  }, [draftSnap.draft, nonMigratingMemberId, pageDefinition, resolvedProfileId]);

  const answerTarget = JSON.stringify([definitionId, pageDefinition?.id, storageTarget]);

  useEffect(() => {
    if (!pageDefinition || draftSnap.isLoading) return;
    form.reset({
      ...defaultValues,
      ...sectionData,
    }, { keepDirtyValues: previewMode && previousAnswerTarget.current === answerTarget });
    previousAnswerTarget.current = answerTarget;
  }, [answerTarget, defaultValues, draftSnap.isLoading, form, pageDefinition, previewMode, sectionData]);

  const optionSources = useMemo(() => ({
    applicants: getApplicantOptions(draftSnap.draft),
    applicantIds: getQuestionnaireApplicantIdOptions(draftSnap.draft, pageDefinition),
    passports: getQuestionnairePassportOptions(draftSnap.draft),
    savedAddresses: getQuestionnaireSavedAddressOptions(draftSnap.draft),
    countryCodes: getQuestionnaireCountryCodeOptions(),
    sponsorNames: getQuestionnaireSponsorNameOptions(draftSnap.draft),
    sponsoredPeople: getQuestionnaireSponsoredPersonOptions(draftSnap.draft),
  }), [draftSnap.draft, pageDefinition]);

  const savePageData = async (data) => {
    if (!pageDefinition) return { success: false, error: "Questionnaire page is not loaded" };
    const storageValues = getQuestionnairePageStorageValues(
      pageDefinition,
      data,
      draftSnap.draft
    );

    if (storageTarget.type === "profile") {
      if (!storageTarget.profileId) return { success: false, error: "Profile ID required" };
      return draftStore.saveProfileSectionData(
        storageTarget.profileId,
        storageTarget.sectionKey,
        preserveRemovedQuestionnaireAnswers(
          pageDefinition,
          draftSnap.draft?.profiles_data?.[storageTarget.profileId]?.[storageTarget.sectionKey],
          questionnairePageOwnsSection(pageDefinition)
          ? storageValues
          : preserveUnmanagedAnswers(
            draftSnap.draft?.profiles_data?.[storageTarget.profileId]?.[storageTarget.sectionKey],
            storageValues
          )
        )
      );
    }

    if (storageTarget.type === "nonMigratingMember") {
      if (!storageTarget.memberId) {
        return { success: false, error: "Non-migrating family member not found" };
      }
      const member = draftStore.getNonMigratingMember(storageTarget.memberId);
      const updates = getQuestionnaireNonMigratingMemberUpdates(
        pageDefinition,
        storageValues,
        member || {}
      );
      if (!updates) return { success: false, error: "Unsupported member questionnaire page" };
      const saved = await draftStore.updateNonMigratingMember(storageTarget.memberId,
        preserveRemovedQuestionnaireAnswers(pageDefinition, member, updates));
      return saved
        ? { success: true }
        : { success: false, error: "Failed to save family member answers" };
    }

    return draftStore.saveSectionData(
      storageTarget.sectionKey,
      preserveRemovedQuestionnaireAnswers(
        pageDefinition,
        getNestedDraftValue(draftSnap.draft, storageTarget.sectionKey),
        preserveUnmanagedAnswers(getNestedDraftValue(draftSnap.draft, storageTarget.sectionKey), storageValues)
      )
    );
  };

  const markPageComplete = async () => {
    const completionKey = getQuestionnaireCompletionKey(pageDefinition);
    if (hasManagedDefinition) {
      return draftStore.markDynamicQuestionnairePageComplete(
        completionKey,
        getQuestionnaireCompletionStamp(
          { id: definitionId, revision: definitionRevision },
          pageDefinition
        ),
        storageTarget.type === "profile"
          ? storageTarget.profileId
          : storageTarget.type === "nonMigratingMember"
            ? storageTarget.memberId
            : null
      );
    }
    if (storageTarget.type === "profile") {
      return draftStore.markProfilePageComplete(storageTarget.profileId, completionKey);
    }
    if (storageTarget.type === "nonMigratingMember") {
      return draftStore.markProfilePageComplete(storageTarget.memberId, completionKey);
    }
    return draftStore.markPageComplete(
      completionKey,
      null,
      storageTarget.sectionKey
    );
  };

  const handleSubmit = async (data) => {
    const sanitizedData = sanitizeQuestionnairePageValues(presentationPageDefinition, data);
    form.reset(sanitizedData);
    if (!validateVisibleRequiredQuestions({ form, page: presentationPageDefinition, values: sanitizedData, draft: draftSnap.draft })) return;

    setIsSaving(true);
    try {
      const result = await savePageData(sanitizedData);
      if (!result.success) {
        toast({ title: "Error", description: result.error || "Failed to save draft", variant: "destructive" });
        return;
      }

      const crmResult = await draftStore.queueQuestionnaireCrmSync({
        pageId: pageDefinition.id,
        profileId: storageTarget.type === "profile"
          ? storageTarget.profileId
          : storageTarget.type === "nonMigratingMember"
            ? storageTarget.memberId
            : null,
        immediate: true,
      });
      if (crmResult && crmResult.success === false && !crmResult.skipped) {
        toast({
          title: "Saved, CRM synchronization failed",
          description: "Your answers were saved and can be retried without re-entering them.",
          variant: "destructive",
        });
      }

      const completionResult = await markPageComplete();
      if (!completionResult.success) {
        toast({
          title: "Complete required information",
          description: completionResult.error || "Please complete this page before continuing.",
          variant: "destructive",
        });
        return;
      }

      const next = getNextRoute(pathname, visaType, draftSnap.currentApplicationId, draftSnap.visaContext);
      if (next) {
        startNavigation(next);
        router.push(next);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleSave = async () => {
    const values = sanitizeQuestionnairePageValues(presentationPageDefinition, form.getValues());
    form.reset(values);

    setIsSaving(true);
    try {
      const result = await savePageData(values);
      if (result.success) {
        let completionResult = { success: true };
        if (hasManagedDefinition) {
          const completionKey = getQuestionnaireCompletionKey(pageDefinition);
          const completionProfileId = storageTarget.type === "profile"
            ? storageTarget.profileId
            : storageTarget.type === "nonMigratingMember"
              ? storageTarget.memberId
              : null;
          const fullCompletionKey = completionProfileId
            ? `${completionKey}__${completionProfileId}`
            : completionKey;
          if (getQuestionnairePageValidationIssues(presentationPageDefinition, values, { draft: draftSnap.draft }).length) {
            completionResult = await draftStore.markDynamicQuestionnairePageIncomplete(
              completionKey,
              completionProfileId
            );
          } else if (draftSnap.completionStatus?.[fullCompletionKey] === true) {
            completionResult = await draftStore.markDynamicQuestionnairePageComplete(
              completionKey,
              getQuestionnaireCompletionStamp(
                { id: definitionId, revision: definitionRevision },
                pageDefinition
              ),
              completionProfileId
            );
          }
        }
        if (!completionResult?.success) {
          toast({
            title: "Draft saved with a warning",
            description:
              completionResult?.error ||
              "Your answers were saved, but the page completion status could not be updated. Please try again.",
            variant: "destructive",
          });
          return;
        }
        const crmMessage = draftStore.crmSync?.message;
        toast({
          title: "Draft saved",
          description: crmMessage || "Your questionnaire answers have been saved.",
        });
      } else {
        toast({ title: "Error", description: result.error || "Failed to save draft", variant: "destructive" });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handlePrevious = () => {
    const prev = getPreviousRoute(pathname, visaType, draftSnap.currentApplicationId, draftSnap.visaContext);
    if (prev) {
      startNavigation(prev);
      router.push(prev);
    }
  };

  if (isLoadingDefinition) {
    return (
      <Card className="rounded-2xl shadow-md bg-white">
        <CardContent className="p-8 text-sm text-gray-600">Loading questionnaire...</CardContent>
      </Card>
    );
  }

  if (!pageDefinition) {
    return (
      <Card className="rounded-2xl shadow-md bg-white">
        <CardContent className="p-8 text-sm text-red-700">Questionnaire page definition was not found.</CardContent>
      </Card>
    );
  }

  const values = form.watch();

  return (
    <Card
      className="rounded-2xl shadow-md bg-white"
      data-testid="dynamic-questionnaire-page"
      data-questionnaire-page-id={presentationPageDefinition.id}
    >
      <CardHeader>
        <CardTitle className="text-2xl font-semibold">{presentationPageDefinition.title}</CardTitle>
        {presentationPageDefinition.introBlocks?.length > 0 && (
          <div className="text-sm text-gray-600 mt-2 space-y-3" data-testid="questionnaire-page-intro">
            {presentationPageDefinition.introBlocks.map(renderIntroBlock)}
          </div>
        )}
      </CardHeader>
      <CardContent>
        <form onSubmit={form.handleSubmit(handleSubmit)}>
          <div className="space-y-8">
            {presentationPageDefinition.metadata?.crmImport && !previewMode ? (
              <QuestionnaireCrmImportCard config={presentationPageDefinition.metadata.crmImport} form={form} />
            ) : null}
            <QuestionRenderer
              answerLayout={getQuestionnairePageAnswerLayout(presentationPageDefinition)}
              form={form}
              optionSources={optionSources}
              questions={presentationPageDefinition.questions}
              repeaterRegistry={repeaterRegistry}
              values={values}
            />

            {draftSnap.crmSync?.state && draftSnap.crmSync.state !== "idle" ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-4 py-3 text-sm">
                <p className={draftSnap.crmSync.state === "failed" ? "text-red-700" : "text-gray-700"}>
                  {draftSnap.crmSync.message
                    || (draftSnap.crmSync.state === "pending"
                      ? "Saved. CRM synchronization pending."
                      : draftSnap.crmSync.state === "succeeded"
                        ? "Saved and synchronized to CRM."
                        : "Saved. CRM synchronization failed. Select Retry CRM sync to try again.")}
                </p>
                {draftSnap.crmSync.retryable ? (
                  <button
                    type="button"
                    className="font-medium text-[#4F726B] underline"
                    onClick={() => draftStore.retryQuestionnaireCrmSync()}
                  >
                    Retry CRM sync
                  </button>
                ) : null}
              </div>
            ) : null}
            <FormNavigation
              onPrev={handlePrevious}
              onNext={form.handleSubmit(handleSubmit)}
              onSave={handleSave}
              loading={isSaving || draftSnap.isSaving}
              submitting={isSaving || draftSnap.isSaving}
              nextLabel="Continue"
              saveLabel="Save Draft"
            />
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
