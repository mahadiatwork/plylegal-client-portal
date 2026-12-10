"use client";

import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useForm, QuestionnaireForm } from "@/components/questionnaire/useQuestionnaireForm";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useState, useEffect, useRef, useMemo } from "react";
import { useSnapshot } from "valtio";
import { draftStore } from "@/stores/draftStore";
import { useToast } from "@/hooks/use-toast";
import { getNextRoute, getPreviousRoute, getVisaTypeFromPath, getApplicationIdFromPathname } from "@/lib/routes";
import { getProfileIdFromSearchParams } from "@/lib/intakeQueryParams";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FormNavigation } from "@/components/FormNavigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ChevronDown, ChevronUp } from "lucide-react";
import { RepeaterTable } from "@/components/RepeaterTable";
import { CitizenshipDialog, citizenshipRowSchema } from "@/components/intake/temporary-work/CitizenshipDialog";
import { useNavigationLoading } from "@/components/NavigationLoadingProvider";
import { showCompletionIssuesToast } from "@/lib/temporaryWorkCompletionUi";

const formSchema = z.object({
  is_main_applicant: z.enum(["yes", "no"]),

  // Person completing questionnaire (shown only if is_main_applicant === "yes")
  completing_family_name: z.string().optional(),
  completing_given_names: z.string().optional(),
  completing_preferred_names: z.string().optional(),
  completing_gender: z.string().optional(),
  completing_birth_day: z.string().optional(),
  completing_birth_month: z.string().optional(),
  completing_birth_year: z.string().optional(),

  // Main applicant details
  prefix: z.string().optional(),
  family_name: z.string().optional(),
  given_names: z.string().optional(),
  gender: z.string().optional(),
  birth_day: z.string().optional(),
  birth_month: z.string().optional(),
  birth_year: z.string().optional(),
  country_of_birth: z.string().trim().min(1, "Country of birth is required"),
  city_of_birth: z.string().trim().min(1, "City or town of birth is required"),
  state_of_birth: z.string().trim().min(1, "State or province of birth is required"),
  marital_status: z.string().optional(),
  marital_status_date_day: z.string().optional(),
  marital_status_date_month: z.string().optional(),
  marital_status_date_year: z.string().optional(),

  citizenship_of_passport_country: z.union([z.enum(["yes", "no"]), z.literal("")]).optional(),
  citizenship_other_than_birth: z.union([z.enum(["yes", "no"]), z.literal("")]).optional(),
  citizenships: z.array(citizenshipRowSchema).optional(),
}).refine(
  (data) => {
    if (data.citizenship_other_than_birth === "yes") {
      return data.citizenships && data.citizenships.length > 0;
    }
    return true;
  },
  { message: "Please add at least one citizenship", path: ["citizenships"] }
);

const sectionKeys = {
  partner: ["mainApplicant.details", "mainApplicant.identity"],
  protection: ["protection_details", "protection_identity"],
  "temporary-work": ["temporary_work_details", "temporary_work_identity"],
};

export default function Page() {
  const router = useRouter();
  const { startNavigation } = useNavigationLoading();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const visaType = getVisaTypeFromPath(pathname);
  const [detailsSectionKey, identitySectionKey] = sectionKeys[visaType] || sectionKeys["temporary-work"];
  const { toast } = useToast();
  const draftSnap = useSnapshot(draftStore);

  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(false);

  // ── Profile-awareness ──────────────────────────────────────────────────────
  const profileId = getProfileIdFromSearchParams(searchParams);
  const appId = getApplicationIdFromPathname(pathname);
  const activeProfile = profileId ? draftSnap.draft?.profiles?.find(p => p.id === profileId) : null;

  /** Profile card on `draft.profiles` (DOB lives here). When URL has no profileId, use main applicant row. */
  const profileForDob = (() => {
    const profiles = draftSnap.draft?.profiles;
    if (!profiles?.length) return null;
    if (profileId) return profiles.find((p) => p.id === profileId) ?? null;
    return profiles.find((p) => p.relationship === "main_applicant") ?? null;
  })();
  const profileDobBirthSig = `${profileForDob?.birth_day ?? ""}|${profileForDob?.birth_month ?? ""}|${profileForDob?.birth_year ?? ""}`;
  const profileIdentitySig = profileForDob
    ? `${profileForDob.family_name ?? ""}|${profileForDob.given_names ?? ""}|${profileForDob.gender ?? ""}`
    : "";

  // Single stable serialized key so useEffect's dependency array never changes length (React 19).
  // Use profileDobBirthSig (primitives) — not the profile object — so Valtio mutations to DOB re-run populate.
  const populateFormKey = useMemo(() => {
    const details =
      profileId != null
        ? draftSnap.draft?.profiles_data?.[profileId]?.details ?? null
        : draftStore.getSectionData(detailsSectionKey) ?? null;
    const identity =
      profileId != null
        ? draftSnap.draft?.profiles_data?.[profileId]?.identity ?? null
        : draftStore.getSectionData(identitySectionKey) ?? null;
    return `${String(draftSnap.isLoading)}|${profileId ?? ""}|${JSON.stringify(details)}|${JSON.stringify(identity)}|${profileDobBirthSig}|${profileIdentitySig}`;
  }, [draftSnap.isLoading, profileId, draftSnap.draft, profileDobBirthSig, profileIdentitySig, detailsSectionKey, identitySectionKey]);
  // ──────────────────────────────────────────────────────────────────────────

  // Set application ID from URL params if available
  useEffect(() => {
    const appIdFromUrl = getApplicationIdFromPathname(pathname);
    if (appIdFromUrl && appIdFromUrl !== draftSnap.currentApplicationId) {
      draftStore.setApplicationId(appIdFromUrl);
      draftStore.loadDraft(appIdFromUrl);
    }
  }, [pathname, draftSnap.currentApplicationId]);

  const form = useForm({
    resolver: zodResolver(formSchema),
    defaultValues: {
      is_main_applicant: "yes", // FIX: Add default value for validation
      completing_family_name: "",
      completing_given_names: "",
      completing_preferred_names: "",
      completing_gender: "",
      completing_birth_day: "",
      completing_birth_month: "",
      completing_birth_year: "",
      prefix: "",
      family_name: "",
      given_names: "",
      gender: "",
      birth_day: "",
      birth_month: "",
      birth_year: "",
      country_of_birth: "",
      city_of_birth: "",
      state_of_birth: "",
      marital_status: "",
      marital_status_date_day: "",
      marital_status_date_month: "",
      marital_status_date_year: "",
      citizenship_of_passport_country: "",
      citizenship_other_than_birth: "",
      citizenships: [],
    },
  });

  // Populate Form — profile-aware
  useEffect(() => {
    if (isSavingRef.current) return;
    if (draftSnap.isLoading) return;

    // Resolve saved data: profile-specific first, fallback to legacy key
    const savedData = profileId
      ? (draftSnap.draft?.profiles_data?.[profileId]?.details || {})
      : draftStore.getSectionData(detailsSectionKey);

    const identityLegacy = profileId
      ? (draftSnap.draft?.profiles_data?.[profileId]?.identity || {})
      : draftStore.getSectionData(identitySectionKey);

    const monthsList = [
      "January","February","March","April","May","June",
      "July","August","September","October","November","December"
    ];
    const normalizeNumber = (val) => { if (!val) return ""; const num = Number(val); return isNaN(num) ? val : String(num); };
    const normalizeMonth = (val) => {
      if (val === null || val === undefined || val === "") return "";
      const s = String(val).trim();
      if (!s) return "";
      if (!isNaN(Number(s))) return String(Number(s));
      const idx = monthsList.findIndex((m) => m.toLowerCase() === s.toLowerCase());
      return idx !== -1 ? String(idx + 1) : "";
    };
    const safeStr = (val) => (val === null || val === undefined) ? "" : String(val);

    // Application Profile stores DOB as: day "01"–"31" (padded), month full name "August", year string.
    // Details <Select> values: day "1"–"31", month "1"–"12". Map profile → form when saved section is empty.
    const profileDob = profileForDob
      ? {
          birth_day: normalizeNumber(profileForDob.birth_day),
          birth_month: normalizeMonth(profileForDob.birth_month),
          birth_year: safeStr(profileForDob.birth_year),
        }
      : { birth_day: "", birth_month: "", birth_year: "" };

    let migratedCitizenships = Array.isArray(savedData?.citizenships) ? savedData.citizenships : [];
    let migratedCotb = savedData?.citizenship_other_than_birth;
    if (
      (!migratedCitizenships || migratedCitizenships.length === 0) &&
      identityLegacy?.citizenships?.length > 0
    ) {
      migratedCitizenships = identityLegacy.citizenships;
      migratedCotb = migratedCotb || "yes";
    }

    if (savedData && Object.keys(savedData).length > 0) {
      const formData = {
        is_main_applicant: safeStr(savedData.is_main_applicant) || "yes",
        completing_family_name: safeStr(savedData.completing_family_name),
        completing_given_names: safeStr(savedData.completing_given_names),
        completing_preferred_names: safeStr(savedData.completing_preferred_names),
        completing_gender: safeStr(savedData.completing_gender),
        completing_birth_day: normalizeNumber(savedData.completing_birth_day),
        completing_birth_month: normalizeMonth(savedData.completing_birth_month),
        completing_birth_year: safeStr(savedData.completing_birth_year),
        prefix: safeStr(savedData.prefix),
        family_name: profileForDob ? safeStr(profileForDob.family_name) : safeStr(savedData.family_name),
        given_names: profileForDob ? safeStr(profileForDob.given_names) : safeStr(savedData.given_names),
        gender: profileForDob ? safeStr(profileForDob.gender) : safeStr(savedData.gender),
        birth_day: normalizeNumber(savedData.birth_day) || profileDob.birth_day,
        birth_month: normalizeMonth(savedData.birth_month) || profileDob.birth_month,
        birth_year: safeStr(savedData.birth_year) || profileDob.birth_year,
        country_of_birth: safeStr(savedData.country_of_birth),
        city_of_birth: safeStr(savedData.city_of_birth),
        state_of_birth: safeStr(savedData.state_of_birth),
        marital_status: safeStr(savedData.marital_status),
        marital_status_date_day: normalizeNumber(savedData.marital_status_date_day),
        marital_status_date_month: normalizeMonth(savedData.marital_status_date_month),
        marital_status_date_year: safeStr(savedData.marital_status_date_year),
        citizenship_of_passport_country: safeStr(savedData.citizenship_of_passport_country) || "",
        citizenship_other_than_birth: safeStr(migratedCotb) || "",
        citizenships: migratedCitizenships,
      };
      const mergedBirthDay = normalizeNumber(savedData.birth_day) || profileDob.birth_day;
      const mergedBirthMonth = normalizeMonth(savedData.birth_month) || profileDob.birth_month;
      const mergedBirthYear = safeStr(savedData.birth_year) || profileDob.birth_year;
      form.reset({ ...formData, birth_day: mergedBirthDay, birth_month: mergedBirthMonth, birth_year: mergedBirthYear });
      setTimeout(() => {
        form.setValue("birth_day", mergedBirthDay);
        form.setValue("birth_month", mergedBirthMonth);
        form.setValue("birth_year", mergedBirthYear);
        if (savedData.marital_status) form.setValue("marital_status", safeStr(savedData.marital_status));
      }, 0);
    } else if (profileForDob) {
      // Pre-fill from profile card when there is no saved details blob yet (incl. legacy route without profileId).
      form.reset({
        is_main_applicant: profileForDob.relationship === 'main_applicant' ? 'yes' : 'no',
        family_name: profileForDob.family_name || "",
        given_names: profileForDob.given_names || "",
        gender: profileForDob.gender || "",
        birth_day: profileDob.birth_day,
        birth_month: profileDob.birth_month,
        birth_year: profileDob.birth_year,
        completing_family_name: "", completing_given_names: "", completing_preferred_names: "",
        completing_gender: "", completing_birth_day: "", completing_birth_month: "", completing_birth_year: "",
        prefix: "", country_of_birth: "", city_of_birth: "", state_of_birth: "",
        marital_status: "", marital_status_date_day: "", marital_status_date_month: "", marital_status_date_year: "",
        citizenship_of_passport_country: "",
        citizenship_other_than_birth: identityLegacy?.citizenships?.length ? "yes" : "",
        citizenships: identityLegacy?.citizenships?.length ? identityLegacy.citizenships : [],
      });
      setTimeout(() => {
        form.setValue("birth_day", profileDob.birth_day);
        form.setValue("birth_month", profileDob.birth_month);
        form.setValue("birth_year", profileDob.birth_year);
      }, 0);
    }
  }, [populateFormKey]);

  const onSubmit = async (data) => {
    setIsSaving(true);
    isSavingRef.current = true;
    try {
      let result;
      if (profileId) {
        const payload = { ...(draftSnap.draft?.profiles_data?.[profileId]?.details || {}), ...data };
        result = await draftStore.saveProfileSectionData(profileId, "details", payload);
      } else {
        const payload = { ...(draftSnap.draft?.[detailsSectionKey] || {}), ...data };
        result = await draftStore.saveSectionData(detailsSectionKey, payload);
      }

      if (result.success) {
        const completionResult = profileId
          ? await draftStore.markProfilePageComplete(profileId, `${visaType}/main-applicant/details`)
          : await draftStore.markPageComplete(`${visaType}/main-applicant/details`, null, detailsSectionKey);

        if (!completionResult.success) {
          showCompletionIssuesToast(toast, completionResult);
          return;
        }

        const next = getNextRoute(pathname, visaType, draftSnap.currentApplicationId, draftSnap.visaContext);
        if (next) {
          startNavigation(next);
          router.push(next);
        }
      } else {
        toast({ title: "Error", description: result.error || "Failed to save draft", variant: "destructive" });
      }
    } finally {
      setIsSaving(false);
      isSavingRef.current = false;
    }
  };

  const handlePrevious = () => {
    const prev = getPreviousRoute(pathname, visaType, draftSnap.currentApplicationId, draftSnap.visaContext);
    if (prev) {
      startNavigation(prev);
      router.push(prev);
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    isSavingRef.current = true;
    try {
      const values = form.getValues();
      let result;
      if (profileId) {
        const payload = { ...(draftSnap.draft?.profiles_data?.[profileId]?.details || {}), ...values };
        result = await draftStore.saveProfileSectionData(profileId, "details", payload);
        await draftStore.markProfilePageComplete(profileId, `${visaType}/main-applicant/details`);
      } else {
        const payload = { ...(draftSnap.draft?.[detailsSectionKey] || {}), ...values };
        result = await draftStore.saveSectionData(detailsSectionKey, payload);
        await draftStore.markPageComplete(`${visaType}/main-applicant/details`, null, detailsSectionKey);
      }
      if (result.success) {
        toast({ title: "Draft saved", description: "Your changes have been saved successfully" });
      } else {
        toast({ title: "Error", description: result.error || "Failed to save draft", variant: "destructive" });
      }
    } finally {
      setIsSaving(false);
      isSavingRef.current = false;
    }
  };

  const days = Array.from({ length: 31 }, (_, i) => (i + 1).toString());
  const months = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  const currentYear = new Date().getFullYear();
  const years = Array.from({ length: 100 }, (_, i) => (currentYear - i).toString());

  const maritalStatuses = [
    "Never Married",
    "Married",
    "De Facto Relationship",
    "Divorced",
    "Widowed",
    "Separated"
  ];

  const citizenshipOfPassportCountry = form.watch("citizenship_of_passport_country");
  const citizenshipOther = form.watch("citizenship_other_than_birth");
  const citizenshipsList = form.watch("citizenships") || [];

  // Watch is_main_applicant for conditional rendering
  const isMainApplicant = form.watch("is_main_applicant");

  return (
    <Card className="rounded-2xl shadow-md bg-white">
      <CardHeader>
        <CardTitle className="text-2xl font-semibold">
          {activeProfile
            ? `Details — ${activeProfile.given_names} ${activeProfile.family_name}`
            : "Main Applicant's Details"}
        </CardTitle>
        <p className="text-sm text-gray-600 mt-2">
          In the Main Applicant section, please provide details about the person who is intending to be the primary applicant.
        </p>
      </CardHeader>
      <CardContent>
        <QuestionnaireForm onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
          
          {/* Personal Information */}
          <div className="space-y-6">
            <h3 className="text-lg font-medium border-b pb-2">Personal Information</h3>
            <div>
              <Label>Family Name</Label>
              <Input {...form.register("family_name")} data-testid="input-family-name" />
              {form.formState.errors.family_name?.message && (
                <p className="text-sm text-red-600 mt-1">{form.formState.errors.family_name.message}</p>
              )}
            </div>

            <div>
              <Label>Given Names</Label>
              <Input {...form.register("given_names")} data-testid="input-given-names" />
              {form.formState.errors.given_names?.message && (
                <p className="text-sm text-red-600 mt-1">{form.formState.errors.given_names.message}</p>
              )}
            </div>

            <div>
              <Label>Gender</Label>
              <RadioGroup
                value={form.watch("gender") || ""}
                onValueChange={(value) => form.setValue("gender", value)}
                className="flex gap-4 mt-2"
                data-testid="radio-gender"
              >
                {["Male", "Female", "Other"].map((gender) => (
                  <div key={gender} className="flex items-center">
                    <RadioGroupItem value={gender} id={`main-gender-${gender.toLowerCase()}`} />
                    <Label htmlFor={`main-gender-${gender.toLowerCase()}`} className="ml-2 cursor-pointer font-normal">
                      {gender}
                    </Label>
                  </div>
                ))}
              </RadioGroup>
              {form.formState.errors.gender?.message && (
                <p className="text-sm text-red-600 mt-1">{form.formState.errors.gender.message}</p>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <Label>Date of Birth - Day</Label>
                <Select
                  value={form.watch("birth_day") || ""}
                  onValueChange={(value) => form.setValue("birth_day", value)}
                >
                  <SelectTrigger data-testid="select-birth-day">
                    <SelectValue placeholder="Choose Day" />
                  </SelectTrigger>
                  <SelectContent>
                    {days.map((day) => (
                      <SelectItem key={day} value={day}>{day}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {form.formState.errors.birth_day?.message && (
                  <p className="text-sm text-red-600 mt-1">{form.formState.errors.birth_day.message}</p>
                )}
              </div>

              <div>
                <Label>Month</Label>
                <Select
                  value={form.watch("birth_month") || ""}
                  onValueChange={(value) => form.setValue("birth_month", value)}
                >
                  <SelectTrigger data-testid="select-birth-month">
                    <SelectValue placeholder="Choose Month" />
                  </SelectTrigger>
                  <SelectContent>
                    {months.map((month, idx) => (
                      <SelectItem key={month} value={(idx + 1).toString()}>{month}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {form.formState.errors.birth_month?.message && (
                  <p className="text-sm text-red-600 mt-1">{form.formState.errors.birth_month.message}</p>
                )}
              </div>

              <div>
                <Label>Year</Label>
                <Select
                  value={form.watch("birth_year") || ""}
                  onValueChange={(value) => form.setValue("birth_year", value)}
                >
                  <SelectTrigger data-testid="select-birth-year">
                    <SelectValue placeholder="Choose Year" />
                  </SelectTrigger>
                  <SelectContent>
                    {years.map((year) => (
                      <SelectItem key={year} value={year}>{year}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {form.formState.errors.birth_year?.message && (
                  <p className="text-sm text-red-600 mt-1">{form.formState.errors.birth_year.message}</p>
                )}
              </div>
            </div>

            <div>
              <Label>What is your marital status?</Label>
              <Select
                value={form.watch("marital_status") || ""}
                onValueChange={(value) => form.setValue("marital_status", value)}
              >
                <SelectTrigger data-testid="select-marital-status">
                  <SelectValue placeholder="Choose Marital Status" />
                </SelectTrigger>
                <SelectContent>
                  {maritalStatuses.map((status) => (
                    <SelectItem key={status} value={status}>{status}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {form.formState.errors.marital_status?.message && (
                <p className="text-sm text-red-600 mt-1">{form.formState.errors.marital_status.message}</p>
              )}
            </div>

            {form.watch("marital_status") && form.watch("marital_status") !== "Never Married" && (
              <div className="space-y-2">
                <Label className="text-sm font-medium">
                  {form.watch("marital_status") === "Married" && "Date of Marriage"}
                  {form.watch("marital_status") === "De Facto Relationship" && "Date De Facto Relationship Began"}
                  {form.watch("marital_status") === "Divorced" && "Date of Divorce"}
                  {form.watch("marital_status") === "Widowed" && "Date of Death of Spouse"}
                  {form.watch("marital_status") === "Separated" && "Date of Separation"} <span className="text-red-600">*</span>
                </Label>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <Label htmlFor="marital_status_date_day" className="text-xs text-gray-600">Day</Label>
                    <Select
                      value={form.watch("marital_status_date_day") || ""}
                      onValueChange={(value) => form.setValue("marital_status_date_day", value)}
                    >
                      <SelectTrigger id="marital_status_date_day">
                        <SelectValue placeholder="Day" />
                      </SelectTrigger>
                      <SelectContent>
                        {days.map((day) => (
                          <SelectItem key={day} value={day}>{day}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <Label htmlFor="marital_status_date_month" className="text-xs text-gray-600">Month</Label>
                    <Select
                      value={form.watch("marital_status_date_month") || ""}
                      onValueChange={(value) => form.setValue("marital_status_date_month", value)}
                    >
                      <SelectTrigger id="marital_status_date_month">
                        <SelectValue placeholder="Month" />
                      </SelectTrigger>
                      <SelectContent>
                        {months.map((month, idx) => (
                          <SelectItem key={month} value={(idx + 1).toString()}>{month}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <Label htmlFor="marital_status_date_year" className="text-xs text-gray-600">Year</Label>
                    <Select
                      value={form.watch("marital_status_date_year") || ""}
                      onValueChange={(value) => form.setValue("marital_status_date_year", value)}
                    >
                      <SelectTrigger id="marital_status_date_year">
                        <SelectValue placeholder="Year" />
                      </SelectTrigger>
                      <SelectContent>
                        {years.map((year) => (
                          <SelectItem key={year} value={year}>{year}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Birthplace Information */}
          <div className="space-y-6">
            <h3 className="text-lg font-medium border-b pb-2">Birthplace Information</h3>
            <div>
              <Label>Country of Birth</Label>
              <Input {...form.register("country_of_birth")} placeholder="Choose Country" data-testid="input-country-of-birth" />
              {form.formState.errors.country_of_birth?.message && (
                <p className="text-sm text-red-600 mt-1">{form.formState.errors.country_of_birth.message}</p>
              )}
            </div>

            <div>
              <Label>City or Town of Birth</Label>
              <Input {...form.register("city_of_birth")} data-testid="input-city-of-birth" />
              {form.formState.errors.city_of_birth?.message && (
                <p className="text-sm text-red-600 mt-1">{form.formState.errors.city_of_birth.message}</p>
              )}
            </div>

            <div>
              <Label>State or Province of Birth</Label>
              <Input {...form.register("state_of_birth")} data-testid="input-state-of-birth" />
              {form.formState.errors.state_of_birth?.message && (
                <p className="text-sm text-red-600 mt-1">{form.formState.errors.state_of_birth.message}</p>
              )}
            </div>
          </div>

          {/* Citizenships */}
          <div className="space-y-6">
            <h3 className="text-lg font-medium border-b pb-2">Citizenships</h3>
            <div>
              <Label className="text-base font-medium mb-3 block">
                Is this applicant a citizen of their country of passport?
              </Label>
              <RadioGroup
                value={citizenshipOfPassportCountry || ""}
                onValueChange={(value) =>
                  form.setValue("citizenship_of_passport_country", value, { shouldValidate: true, shouldDirty: true })
                }
                className="flex gap-4"
              >
                <div className="flex items-center">
                  <RadioGroupItem value="yes" id="passport-citizen-yes" />
                  <Label htmlFor="passport-citizen-yes" className="ml-2 cursor-pointer font-normal">Yes</Label>
                </div>
                <div className="flex items-center">
                  <RadioGroupItem value="no" id="passport-citizen-no" />
                  <Label htmlFor="passport-citizen-no" className="ml-2 cursor-pointer font-normal">No</Label>
                </div>
              </RadioGroup>
              {form.formState.errors.citizenship_of_passport_country?.message && (
                <p className="text-sm text-red-600 mt-1">{form.formState.errors.citizenship_of_passport_country.message}</p>
              )}
            </div>
            <div>
              <Label className="text-base font-medium mb-3 block">
                Is this applicant a citizen of any other country?
              </Label>
              <RadioGroup
                value={citizenshipOther || ""}
                onValueChange={(value) => {
                  form.setValue("citizenship_other_than_birth", value, { shouldValidate: true, shouldDirty: true });
                  if (value === "no") {
                    form.setValue("citizenships", [], { shouldValidate: true, shouldDirty: true });
                  }
                }}
                className="flex gap-4"
              >
                <div className="flex items-center">
                  <RadioGroupItem value="yes" id="cotb-yes" />
                  <Label htmlFor="cotb-yes" className="ml-2 cursor-pointer font-normal">Yes</Label>
                </div>
                <div className="flex items-center">
                  <RadioGroupItem value="no" id="cotb-no" />
                  <Label htmlFor="cotb-no" className="ml-2 cursor-pointer font-normal">No</Label>
                </div>
              </RadioGroup>
              {form.formState.errors.citizenship_other_than_birth?.message && (
                <p className="text-sm text-red-600 mt-1">{form.formState.errors.citizenship_other_than_birth.message}</p>
              )}
            </div>
            {citizenshipOther === "yes" && (
              <div className="mt-4">
                <p className="text-sm text-gray-600 mb-4">
                  Enter details of each other citizenship held by this applicant.
                </p>
                <RepeaterTable
                  data={citizenshipsList}
                  fieldName="citizenships"
                  columns={[
                    { key: "country", label: "Country" },
                    { key: "how_obtained", label: "How was this Citizenship obtained?" },
                    {
                      key: "date_obtained_day",
                      label: "Date Obtained",
                      format: (row) =>
                        `${row.date_obtained_day || ""} ${row.date_obtained_month || ""} ${row.date_obtained_year || ""}`,
                    },
                  ]}
                  onAdd={(newRow) => {
                    const updated = [...citizenshipsList, newRow];
                    form.setValue("citizenships", updated, { shouldValidate: true, shouldDirty: true, shouldTouch: true });
                  }}
                  onEdit={(index, updatedRow) => {
                    const updated = [...citizenshipsList];
                    updated[index] = updatedRow;
                    form.setValue("citizenships", updated, { shouldValidate: true, shouldDirty: true, shouldTouch: true });
                  }}
                  onDelete={(index) => {
                    const updated = citizenshipsList.filter((_, i) => i !== index);
                    form.setValue("citizenships", updated, { shouldValidate: true, shouldDirty: true, shouldTouch: true });
                  }}
                  DialogComponent={CitizenshipDialog}
                  addButtonText="Add"
                  testIdPrefix="details-citizenship"
                />
                {form.formState.errors.citizenships && (
                  <p className="text-sm text-red-600 mt-2">{form.formState.errors.citizenships.message}</p>
                )}
              </div>
            )}
          </div>

          {/* Form Navigation */}
          <FormNavigation
            onPrev={handlePrevious}
            onNext={form.handleSubmit(onSubmit)}
            onSave={handleSave}
            loading={isSaving}
            submitting={isSaving}
            saveLabel="Save Draft"
            nextLabel="Continue"
          />
        </QuestionnaireForm>
      </CardContent>
    </Card>
  );
}
