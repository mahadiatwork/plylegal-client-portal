"use client";

import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useForm, QuestionnaireForm } from "@/components/questionnaire/useQuestionnaireForm";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useState, useEffect } from "react";
import { useSnapshot } from "valtio";
import { draftStore } from "@/stores/draftStore";
import { useToast } from "@/hooks/use-toast";
import { getNextRoute, getPreviousRoute, getVisaTypeFromPath } from "@/lib/routes";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormNavigation } from "@/components/FormNavigation";
import { RepeaterTable } from "@/components/RepeaterTable";
import { QuestionnaireCopyText } from "@/components/questionnaire/QuestionnaireCopyContext";
import { DialogFooter } from "@/components/ui/dialog";
import { Loader2 } from "lucide-react";
import { useNavigationLoading } from "@/components/NavigationLoadingProvider";
import { showCompletionIssuesToast } from "@/lib/temporaryWorkCompletionUi";
import { COUNTRIES } from "@/reuseable/countries";

const formSchema = z.object({
  // Question 1: Other Names
  has_other_names: z.enum(["yes", "no"]),
  other_names: z.array(z.object({
    family_name: z.string(),
    given_names: z.string(),
    reason_for_change: z.string(),
    has_evidence: z.string().optional(),
    evidence_type: z.string().optional(),
    document_issue_day: z.string().optional(),
    document_issue_month: z.string().optional(),
    document_issue_year: z.string().optional(),
    document_reference_number: z.string().optional(),
    issuing_country: z.string().optional(),
    issuing_state: z.string().optional(),
    place_of_issue: z.string().optional(),
  })).optional(),

  // Question 2: Chinese Commercial Code
  use_chinese_code: z.enum(["yes", "no"]),
  chinese_code: z.string().optional(),

  // Question 3: Russian Descent
  russian_descent: z.enum(["yes", "no"]),
  patronymic_family_name: z.string().optional(),
  patronymic_given_names: z.string().optional(),

  // Question 4: Previous Date of Birth
  has_prev_dob: z.enum(["yes", "no"]),
  prev_dobs: z.array(z.object({
    date_of_birth: z.string(),
  })).optional(),
});

const REASON_OPTIONS = [
  "Adoption",
  "Alternative spelling",
  "Anglicisation of name",
  "Birth",
  "Cultural origins",
  "Divorce",
  "Gender change",
  "Maiden name",
  "Marriage",
  "Name in full",
  "Nickname",
  "Preferred name",
  "Prefix and/or suffix",
  "Religious name",
  "Reordering of name",
  "Split or joining name",
  "Transliteration",
  "Truncation",
  "Other"
];

const EVIDENCE_TYPE_OPTIONS = [
  "Adoption papers",
  "Deed Poll/Change of Name Certificate",
  "Divorce Certificate",
  "Marriage Certificate",
  "Other Document"
];

const dialogSchema = z.object({
  family_name: z.string().min(1, "Family name is required"),
  given_names: z.string().min(1, "Given names are required"),
  reason_for_change: z.string().min(1, "Reason for change is required"),
  has_evidence: z.string(),
  evidence_type: z.string().optional(),
  document_issue_day: z.string().optional(),
  document_issue_month: z.string().optional(),
  document_issue_year: z.string().optional(),
  document_reference_number: z.string().optional(),
  issuing_country: z.string().optional(),
  issuing_state: z.string().optional(),
  place_of_issue: z.string().optional(),
});

const prevDobDialogSchema = z.object({
  date_of_birth: z.string().min(1, "Date of birth is required"),
});

// Other Name Dialog Component
function OtherNameDialog({ editingRow, onSave, onCancel }) {
  const row = editingRow;
  const initialHasEvidence = row?.has_evidence !== undefined ? row.has_evidence : "no";
  const [hasEvidence, setHasEvidence] = useState(initialHasEvidence);

  const dialogForm = useForm({
    resolver: zodResolver(dialogSchema),
    defaultValues: row || {
      family_name: "",
      given_names: "",
      reason_for_change: "",
      has_evidence: "no",
      evidence_type: "",
      document_issue_day: "",
      document_issue_month: "",
      document_issue_year: "",
      document_reference_number: "",
      issuing_country: "",
      issuing_state: "",
      place_of_issue: "",
    },
  });

  useEffect(() => {
    if (row?.has_evidence !== undefined) {
      setHasEvidence(row.has_evidence);
      dialogForm.setValue("has_evidence", row.has_evidence);
    }
  }, [row]);

  const handleFormSubmit = (data) => {
    onSave(data);
  };

  const days = Array.from({ length: 31 }, (_, i) => (i + 1).toString());
  const months = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  const currentYear = new Date().getFullYear();
  const years = Array.from({ length: 100 }, (_, i) => (currentYear - i).toString());

  return (
    <div className="space-y-4">
      <div>
        <Label htmlFor="family_name">Family Name <span className="text-red-500">*</span></Label>
        <Input
          id="family_name"
          {...dialogForm.register("family_name")}
          data-testid="input-family-name"
        />
        {dialogForm.formState.errors.family_name && (
          <p className="text-sm text-red-600 mt-1">{dialogForm.formState.errors.family_name.message}</p>
        )}
      </div>

      <div>
        <Label htmlFor="given_names">Given Names <span className="text-red-500">*</span></Label>
        <Input
          id="given_names"
          {...dialogForm.register("given_names")}
          data-testid="input-given-names"
        />
        {dialogForm.formState.errors.given_names && (
          <p className="text-sm text-red-600 mt-1">{dialogForm.formState.errors.given_names.message}</p>
        )}
      </div>

      <div>
        <Label htmlFor="reason_for_change">Reason for Change <span className="text-red-500">*</span></Label>
        <Select
          value={dialogForm.watch("reason_for_change")}
          onValueChange={(value) => dialogForm.setValue("reason_for_change", value, { shouldValidate: true })}
        >
          <SelectTrigger data-testid="select-reason-for-change">
            <SelectValue placeholder="Choose Reason for Change" />
          </SelectTrigger>
          <SelectContent position="popper" className="max-h-[200px] overflow-y-auto">
            {REASON_OPTIONS.map((reason) => (
              <SelectItem key={reason} value={reason}>{reason}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {dialogForm.formState.errors.reason_for_change && (
          <p className="text-sm text-red-600 mt-1">{dialogForm.formState.errors.reason_for_change.message}</p>
        )}
      </div>

      <div className="pt-4 border-t border-gray-200">
        <QuestionnaireCopyText as="h3" className="text-base font-medium text-gray-900 mb-3">Other Name Evidence</QuestionnaireCopyText>

        <div className="mb-4">
          <Label className="text-sm font-normal mb-2 block">
            Do you have identity documents for this name?
          </Label>
          <RadioGroup
            value={hasEvidence}
            onValueChange={(value) => {
              setHasEvidence(value);
              dialogForm.setValue("has_evidence", value);
            }}
            className="flex gap-4"
            data-testid="radio-has-evidence"
          >
            <div className="flex items-center" data-testid="radio-evidence-yes">
              <RadioGroupItem value="yes" id="evidence-yes" />
              <Label htmlFor="evidence-yes" className="ml-2 cursor-pointer font-normal">
                Yes
              </Label>
            </div>
            <div className="flex items-center" data-testid="radio-evidence-no">
              <RadioGroupItem value="no" id="evidence-no" />
              <Label htmlFor="evidence-no" className="ml-2 cursor-pointer font-normal">
                No
              </Label>
            </div>
          </RadioGroup>
        </div>

        {hasEvidence === "yes" && (
          <div className="space-y-4">
            <div>
              <Label htmlFor="evidence_type">Evidence Type</Label>
              <Select
                value={dialogForm.watch("evidence_type")}
                onValueChange={(value) => dialogForm.setValue("evidence_type", value)}
              >
                <SelectTrigger data-testid="select-evidence-type">
                  <SelectValue placeholder="Choose Evidence Type" />
                </SelectTrigger>
                <SelectContent position="popper">
                  {EVIDENCE_TYPE_OPTIONS.map((type) => (
                    <SelectItem key={type} value={type}>{type}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="mb-2 block">Date of Document Issue</Label>
              <div className="grid grid-cols-3 gap-2">
                <Select
                  value={dialogForm.watch("document_issue_day")}
                  onValueChange={(value) => dialogForm.setValue("document_issue_day", value)}
                >
                  <SelectTrigger data-testid="select-document-day">
                    <SelectValue placeholder="Choose Day" />
                  </SelectTrigger>
                  <SelectContent position="popper" className="max-h-[200px] overflow-y-auto">
                    {days.map((day) => (
                      <SelectItem key={day} value={day}>{day}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select
                  value={dialogForm.watch("document_issue_month")}
                  onValueChange={(value) => dialogForm.setValue("document_issue_month", value)}
                >
                  <SelectTrigger data-testid="select-document-month">
                    <SelectValue placeholder="Choose Month" />
                  </SelectTrigger>
                  <SelectContent position="popper" className="max-h-[200px] overflow-y-auto">
                    {months.map((month, idx) => (
                      <SelectItem key={month} value={(idx + 1).toString()}>{month}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select
                  value={dialogForm.watch("document_issue_year")}
                  onValueChange={(value) => dialogForm.setValue("document_issue_year", value)}
                >
                  <SelectTrigger data-testid="select-document-year">
                    <SelectValue placeholder="Choose Year" />
                  </SelectTrigger>
                  <SelectContent position="popper" className="max-h-[200px] overflow-y-auto">
                    {years.map((year) => (
                      <SelectItem key={year} value={year}>{year}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div>
              <Label htmlFor="document_reference_number">Document Reference Number</Label>
              <Input
                id="document_reference_number"
                {...dialogForm.register("document_reference_number")}
                data-testid="input-document-reference"
              />
            </div>

            <div>
              <Label htmlFor="issuing_country">Issuing Country</Label>
              <Select
                value={dialogForm.watch("issuing_country")}
                onValueChange={(value) => dialogForm.setValue("issuing_country", value, { shouldValidate: true, shouldDirty: true })}
              >
                <SelectTrigger id="issuing_country" data-testid="select-issuing-country">
                  <SelectValue placeholder="Choose Country" />
                </SelectTrigger>
                <SelectContent position="popper" className="max-h-[min(20rem,var(--radix-select-content-available-height))]">
                  {COUNTRIES.map((country) => (
                    <SelectItem key={country} value={country}>{country}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label htmlFor="issuing_state">Issuing State / Province</Label>
              <Input
                id="issuing_state"
                {...dialogForm.register("issuing_state")}
                data-testid="input-issuing-state"
              />
            </div>

            <div>
              <Label htmlFor="place_of_issue">Place of Issue / Issuing Authority</Label>
              <Input
                id="place_of_issue"
                {...dialogForm.register("place_of_issue")}
                data-testid="input-place-of-issue"
              />
            </div>
          </div>
        )}
      </div>

      <DialogFooter className="gap-2 sm:gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          data-testid="button-cancel"
        >
          Cancel
        </Button>
        <Button
          type="button"
          onClick={dialogForm.handleSubmit(handleFormSubmit)}
          className="bg-[#4F726B] hover:bg-[#4F726B] text-white"
          data-testid="button-ok"
        >
          Save
        </Button>
      </DialogFooter>
    </div>
  );
}

// Previous Date of Birth Dialog Component
function PreviousDOBDialog({ editingRow, onSave, onCancel }) {
  const row = editingRow;

  const dialogForm = useForm({
    resolver: zodResolver(prevDobDialogSchema),
    defaultValues: row || {
      date_of_birth: "",
    },
  });

  const handleFormSubmit = (data) => {
    onSave(data);
  };

  return (
    <div className="space-y-4">
      <div>
        <Label htmlFor="date_of_birth">Date of Birth <span className="text-red-500">*</span></Label>
        <Input
          id="date_of_birth"
          type="date"
          {...dialogForm.register("date_of_birth")}
          data-testid="input-date-of-birth"
          className="w-full"
        />
        {dialogForm.formState.errors.date_of_birth && (
          <p className="text-sm text-red-600 mt-1">{dialogForm.formState.errors.date_of_birth.message}</p>
        )}
      </div>

      <DialogFooter className="gap-2 sm:gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          data-testid="button-cancel-dob"
        >
          Cancel
        </Button>
        <Button
          type="button"
          onClick={dialogForm.handleSubmit(handleFormSubmit)}
          className="bg-[#4F726B] hover:bg-[#4F726B] text-white"
          data-testid="button-save-dob"
        >
          Save
        </Button>
      </DialogFooter>
    </div>
  );
}

function sanitizeOtherNames(otherNames) {
  if (!Array.isArray(otherNames)) return [];
  return otherNames.map((row) => {
    const { use_in_application, ...cleanRow } = row || {};
    return cleanRow;
  });
}

function sanitizeOtherData(data) {
  return {
    ...data,
    other_names: sanitizeOtherNames(data?.other_names),
  };
}

export default function Page() {
  const router = useRouter();
  const { startNavigation } = useNavigationLoading();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const visaType = getVisaTypeFromPath(pathname);
  const { toast } = useToast();
  const draftSnap = useSnapshot(draftStore);
  const [isSaving, setIsSaving] = useState(false);

  const profileId = searchParams.get('profileId');

  // Set application ID from URL params if available
  useEffect(() => {
    const appIdFromUrl = searchParams.get('applicationId');
    if (appIdFromUrl && appIdFromUrl !== draftSnap.currentApplicationId) {
      draftStore.setApplicationId(appIdFromUrl);
      draftStore.loadDraft(appIdFromUrl);
    }
  }, [searchParams, draftSnap.currentApplicationId]);

  const form = useForm({
    resolver: zodResolver(formSchema),
    defaultValues: {
      has_other_names: "no",
      other_names: [],
      // FIX: Add all missing fields here with their default/initial values
      use_chinese_code: "no",
      chinese_code: "",
      russian_descent: "no",
      patronymic_family_name: "",
      patronymic_given_names: "",
      has_prev_dob: "no",
      prev_dobs: [],
    },
  });

  // Watch form values
  const hasOtherNames = form.watch("has_other_names");
  const otherNames = form.watch("other_names") || [];

  // Populate Form
  useEffect(() => {
    const savedData = profileId
      ? draftSnap.draft?.profiles_data?.[profileId]?.other || {}
      : draftSnap.draft?.temporary_work_other || {};

    // FIX: Only reset if we actually have data, preventing overwrites with empty objects
    if (savedData && Object.keys(savedData).length > 0) {

      // FIX: Helper to safely convert incoming DB data to Strings for Select components
      const safeStr = (val) => (val === null || val === undefined) ? "" : String(val);

      const formData = {
        // FIX: Ensure all fields are explicitly loaded and default to something safe
        has_other_names: safeStr(savedData.has_other_names) || "no",
        other_names: sanitizeOtherNames(savedData.other_names),

        use_chinese_code: safeStr(savedData.use_chinese_code) || "no",
        chinese_code: safeStr(savedData.chinese_code) || "",
        russian_descent: safeStr(savedData.russian_descent) || "no",
        patronymic_family_name: safeStr(savedData.patronymic_family_name) || "",
        patronymic_given_names: safeStr(savedData.patronymic_given_names) || "",
        has_prev_dob: safeStr(savedData.has_prev_dob) || "no",
        prev_dobs: savedData.prev_dobs || [],
      };

      // Use reset to properly update all form fields
      form.reset(formData);
    }
  }, [draftSnap.draft?.temporary_work_other, draftSnap.draft?.profiles_data, profileId, form]);

  const onSubmit = async (data) => {
    const sanitizedData = sanitizeOtherData(data);
    const result = profileId
      ? await draftStore.saveProfileSectionData(profileId, "other", sanitizedData)
      : await draftStore.saveSectionData("temporary_work_other", sanitizedData);

    if (result.success) {
      const completionResult = profileId
        ? await draftStore.markProfilePageComplete(profileId, `${visaType}/main-applicant/other`)
        : await draftStore.markPageComplete(`${visaType}/main-applicant/other`, null, "temporary_work_other");

      if (!completionResult.success) {
        showCompletionIssuesToast(toast, completionResult);
        return;
      }

      const next = getNextRoute(pathname, visaType, draftSnap.currentApplicationId, draftSnap.visaContext);
      startNavigation(next);
      if (next) router.push(next);
    } else {
      toast({
        title: "Error",
        description: result.error || "Failed to save draft",
        variant: "destructive",
      });
    }
  };

  const handlePrevious = () => {
    const prev = getPreviousRoute(pathname, visaType, draftSnap.currentApplicationId, draftSnap.visaContext);
    startNavigation(prev);
    if (prev) router.push(prev);
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const isValid = await form.trigger();
      if (!isValid) {
        toast({
          title: "Validation error",
          description: "Please fix the errors in the form before saving",
          variant: "destructive",
        });
        return;
      }

      const values = sanitizeOtherData(form.getValues());
      const result = profileId
        ? await draftStore.saveProfileSectionData(profileId, "other", values)
        : await draftStore.saveSectionData("temporary_work_other", values);

      if (result.success) {
        if (profileId) {
          await draftStore.markProfilePageComplete(profileId, `${visaType}/main-applicant/other`);
        } else {
          await draftStore.markPageComplete(`${visaType}/main-applicant/other`);
        }
        toast({
          title: "Draft saved",
          description: "Your changes have been saved successfully",
        });
      } else {
        toast({
          title: "Error",
          description: result.error || "Failed to save draft",
          variant: "destructive",
        });
      }
    } catch (error) {
      toast({
        title: "Error",
        description: error?.message || "Failed to save draft",
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  // FIX: Update the synchronization logic for other_names
  const updateOtherNames = async (newNames) => {
    const sanitizedNames = sanitizeOtherNames(newNames);
    form.setValue("other_names", sanitizedNames, { shouldValidate: true, shouldDirty: true, shouldTouch: true });

    // FIX: Use the complete current state and override just the updated array
    const currentValues = sanitizeOtherData(form.getValues());
    if (profileId) {
      await draftStore.saveProfileSectionData(profileId, "other", {
        ...currentValues,
        other_names: sanitizedNames
      });
    } else {
      await draftStore.saveSectionData("temporary_work_other", {
        ...currentValues,
        other_names: sanitizedNames
      });
    }
  };

  // FIX: Update the synchronization logic for prev_dobs
  const updatePrevDobs = async (newDobs) => {
    form.setValue("prev_dobs", newDobs, { shouldValidate: true, shouldDirty: true, shouldTouch: true });

    // FIX: Use the complete current state and override just the updated array
    const currentValues = sanitizeOtherData(form.getValues());
    if (profileId) {
      await draftStore.saveProfileSectionData(profileId, "other", {
        ...currentValues,
        prev_dobs: newDobs
      });
    } else {
      await draftStore.saveSectionData("temporary_work_other", {
        ...currentValues,
        prev_dobs: newDobs
      });
    }
  };

  const otherNameColumns = [
    { key: "family_name", label: "Family Name" },
    { key: "given_names", label: "Given Names" },
    { key: "reason_for_change", label: "Reason for Change" },
  ];

  const prevDobColumns = [
    {
      key: "date_of_birth",
      label: "Date of Birth",
      format: (row) => {
        if (!row.date_of_birth) return "";
        try {
          const date = new Date(row.date_of_birth);
          return date.toLocaleDateString('en-AU', { day: '2-digit', month: 'short', year: 'numeric' });
        } catch {
          return row.date_of_birth;
        }
      }
    },
  ];

  return (
    <Card className="rounded-2xl shadow-md bg-white">
      <CardHeader>
        <CardTitle className="text-2xl font-semibold">Main Applicant's Other Details</CardTitle>
        <p className="text-sm text-gray-600 mt-2">
          In this section, provide additional details about the main applicant.
        </p>
      </CardHeader>
      <CardContent>
        <QuestionnaireForm onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
          <div className="space-y-8">
            <h2 className="text-lg font-medium text-gray-900">Other Personal Details</h2>

            {/* Question 1: Other Names */}
            <div className="space-y-4">
              <div>
                <Label className="text-base font-normal text-gray-900">
                  Have you ever had or been known by any other Name or Alias, or had a different name spelling?
                </Label>
                <RadioGroup
                  value={form.watch("has_other_names")}
                  onValueChange={(value) => form.setValue("has_other_names", value)}
                  className="flex gap-4 mt-2"
                  data-testid="radio-has-other-names"
                >
                  <div className="flex items-center">
                    <RadioGroupItem value="yes" id="other-names-yes" data-testid="radio-other-names-yes" />
                    <Label htmlFor="other-names-yes" className="ml-2 cursor-pointer font-normal">
                      Yes
                    </Label>
                  </div>
                  <div className="flex items-center">
                    <RadioGroupItem value="no" id="other-names-no" data-testid="radio-other-names-no" />
                    <Label htmlFor="other-names-no" className="ml-2 cursor-pointer font-normal">
                      No
                    </Label>
                  </div>
                </RadioGroup>
                {form.formState.errors.has_other_names?.message && (
                  <p className="text-sm text-red-600 mt-1">{form.formState.errors.has_other_names.message}</p>
                )}
              </div>

              {hasOtherNames === "yes" && (
                <div className="pl-0 mt-4">
                  <RepeaterTable
                    data={otherNames}
                    fieldName="other_names"
                    columns={otherNameColumns}
                    onAdd={(row) => updateOtherNames([...otherNames, row])}
                    onEdit={(index, row) => {
                      const updated = [...otherNames];
                      updated[index] = row;
                      updateOtherNames(updated);
                    }}
                    onDelete={(index) => {
                      const updated = otherNames.filter((_, i) => i !== index);
                      updateOtherNames(updated);
                    }}
                    DialogComponent={OtherNameDialog}
                    addButtonText="Add"
                    emptyMessage="No other names added"
                    dialogTitle="Add other name"
                    testIdPrefix="other-name"
                  />
                </div>
              )}
            </div>

          </div>

          {/* Desktop Navigation */}
          <FormNavigation
            onPrev={handlePrevious}
            onNext={form.handleSubmit(onSubmit)}
            onSave={handleSave}
            nextLabel="Continue"
            loading={draftSnap.isSaving}
          />
        </QuestionnaireForm>
      </CardContent>

      {/* Mobile Navigation */}

    </Card>
  );
}
