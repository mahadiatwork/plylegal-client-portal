"use client";

import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useSnapshot } from "valtio";
import { draftStore } from "@/stores/draftStore";
import { authStore } from "@/stores";
import { useToast } from "@/hooks/use-toast";
import { buildIntakeHref, getApplicationIdFromPathname, getNextRoute, getNonMigratingCompletionPrefix, getPreviousRoute, getVisaTypeFromPath } from "@/lib/routes";
import { getApplicationIdFromSearchParams } from "@/lib/intakeQueryParams";
import { useState, useEffect, useCallback } from "react";
import { useForm, useFieldArray } from "@/components/questionnaire/useQuestionnaireForm";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Plus,
  Pencil,
  Trash2,
  UserMinus,
  CheckCircle2,
  Loader2,
} from "lucide-react";
import { FormNavigation } from "@/components/FormNavigation";
import { useNavigationLoading } from "@/components/NavigationLoadingProvider";
import {
  QuestionnaireCopyFieldScope,
  QuestionnaireCopyText,
  useQuestionnaireCopy,
  useQuestionnaireRemovalContext,
  useQuestionnaireRemovalPolicy,
} from "@/components/questionnaire/QuestionnaireCopyContext";

const DAYS = Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, "0"));
const MONTHS = [
  "January","February","March","April","May","June",
  "July","August","September","October","November","December",
];
const currentYear = new Date().getFullYear();
const YEARS = Array.from({ length: 100 }, (_, i) => String(currentYear - i));

const NON_MIGRATING_RELATIONSHIPS = [
  { value: "spouse", label: "Spouse" },
  { value: "partner", label: "Partner" },
  { value: "child", label: "Child" },
  { value: "parent", label: "Parent" },
  { value: "sibling", label: "Sibling" },
  { value: "other_dependent", label: "Other Dependent" },
];

// Two-part Other Family page. It only switches on when the builder has saved
// otherFamilyParts on this section; without it the page behaves exactly as before.
const OTHER_FAMILY_PART_RELATIONSHIPS = {
  partnerChildren: ["spouse", "partner", "child", "other_dependent"],
  parentsSiblings: ["parent", "sibling"],
};
const OTHER_FAMILY_PART_ANSWER_KEYS = {
  partnerChildren: "has_other_family_partner_children",
  parentsSiblings: "has_other_family_parents_siblings",
};
const OTHER_FAMILY_PART_DEFAULTS = {
  partnerChildren: {
    heading: "Spouse, Partner and Children",
    question: "Do any of the applicants have a spouse or de facto partner, children or stepchildren who are not already included in this questionnaire?",
    addLabel: "Add Family Member",
  },
  parentsSiblings: {
    heading: "Parents and Siblings",
    question: "Do any of the applicants have parents or siblings whose details have not already been provided in this questionnaire?",
    addLabel: "Add Family Member",
  },
};
const OTHER_FAMILY_APPLICANT_QUESTION_DEFAULT = "Which applicant does this relate to?";

function getPartForRelationship(relationship) {
  return OTHER_FAMILY_PART_RELATIONSHIPS.parentsSiblings.includes(relationship) ? "parentsSiblings" : "partnerChildren";
}

function readOtherFamilyParts(settings) {
  if (!settings || typeof settings !== "object") return null;
  const parts = ["partnerChildren", "parentsSiblings"]
    .filter((key) => settings[key] && settings[key].enabled !== false)
    .map((key) => ({
      key,
      heading: settings[key].heading ?? OTHER_FAMILY_PART_DEFAULTS[key].heading,
      question: settings[key].question || OTHER_FAMILY_PART_DEFAULTS[key].question,
      addLabel: settings[key].addLabel || OTHER_FAMILY_PART_DEFAULTS[key].addLabel,
    }));
  return parts.length ? parts : null;
}

const RELATIONSHIP_STATUSES = [
  { value: "never_married", label: "Never Married" },
  { value: "married", label: "Married" },
  { value: "de_facto", label: "De Facto" },
  { value: "separated", label: "Separated" },
  { value: "divorced", label: "Divorced" },
  { value: "widowed", label: "Widowed" },
];

const OTHER_NAME_TYPES = [
  { value: "alias", label: "Alias" },
  { value: "maiden_name", label: "Maiden Name" },
  { value: "name_at_birth", label: "Name at Birth" },
  { value: "other_spelling", label: "Other Spelling" },
];

const nmfSchema = z.object({
  relationship: z.string().min(1, "Relationship is required"),
  relationship_status: z.string().optional(),
  related_applicant_id: z.string().optional(),
  has_current_passport: z.enum(["yes", "no"]),
  passport_family_name: z.string().optional(),
  passport_given_names: z.string().optional(),
  passport_sex: z.string().optional(),
  passport_dob_day: z.string().optional(),
  passport_dob_month: z.string().optional(),
  passport_dob_year: z.string().optional(),
  has_national_identity_card: z.enum(["yes", "no"]).optional(),
  place_of_birth_town: z.string().optional(),
  place_of_birth_state: z.string().optional(),
  place_of_birth_country: z.string().optional(),
  contact_phone: z.string().optional(),
  address_line_1: z.string().optional(),
  address_line_2: z.string().optional(),
  address_suburb: z.string().optional(),
  address_state: z.string().optional(),
  address_postcode: z.string().optional(),
  address_country: z.string().optional(),
  other_names: z.array(z.object({
    family_name: z.string().optional(),
    given_names: z.string().optional(),
    type: z.string().optional(),
  })).optional(),
  citizenship_has_other: z.enum(["yes", "no"]).optional(),
  citizenship_countries: z.string().optional(),
  has_other_identity_documents: z.enum(["yes", "no"]).optional(),
  requires_health_examination: z.enum(["yes", "no"]).optional(),
});

const MONTH_NUM_TO_NAME_NMF = {
  "01": "January", "02": "February", "03": "March", "04": "April",
  "05": "May", "06": "June", "07": "July", "08": "August",
  "09": "September", "10": "October", "11": "November", "12": "December",
};

function CopyLabel({ children, fieldName, ...props }) {
  return (
    <QuestionnaireCopyText as={Label} kind="labels" fieldName={fieldName} {...props}>
      {children}
    </QuestionnaireCopyText>
  );
}

function CopyInput({ fieldName, placeholder, ...props }) {
  const copyPlaceholder = useQuestionnaireCopy("placeholders", fieldName);
  return <Input {...props} placeholder={copyPlaceholder(placeholder)} />;
}

function CopySelectValue({ fieldName, placeholder }) {
  const copyPlaceholder = useQuestionnaireCopy("placeholders", fieldName);
  return <SelectValue placeholder={copyPlaceholder(placeholder)} />;
}

function CopyOption({ children, fieldName }) {
  return <QuestionnaireCopyText kind="options" fieldName={fieldName}>{children}</QuestionnaireCopyText>;
}

function CopySectionHeading({ children }) {
  return (
    <QuestionnaireCopyText as="h3" kind="labels" className="text-sm font-semibold text-gray-700 uppercase tracking-wide border-b pb-1">
      {children}
    </QuestionnaireCopyText>
  );
}

function getNmfDisplayName(member) {
  const family = member.passport?.family_name || "";
  const given = member.passport?.given_names || "";
  const name = [given, family].filter(Boolean).join(" ");
  return name || "Unnamed Member";
}

function getNmfRelationshipLabel(rel) {
  return NON_MIGRATING_RELATIONSHIPS.find(r => r.value === rel)?.label || rel || "—";
}

function NonMigratingMemberDialog({ open, onClose, onSave, editingMember, availableCrmNonMigrating = [], isSaving = false, partKey = null, applicantOptions = [], applicantQuestion = OTHER_FAMILY_APPLICANT_QUESTION_DEFAULT }) {
  const [selectedCrmId, setSelectedCrmId] = useState(null);

  const form = useForm({
    resolver: zodResolver(nmfSchema),
    defaultValues: {
      relationship: "",
      relationship_status: "",
      related_applicant_id: "",
      has_current_passport: "no",
      passport_family_name: "",
      passport_given_names: "",
      passport_sex: "",
      passport_dob_day: "",
      passport_dob_month: "",
      passport_dob_year: "",
      has_national_identity_card: "no",
      place_of_birth_town: "",
      place_of_birth_state: "",
      place_of_birth_country: "",
      contact_phone: "",
      address_line_1: "",
      address_line_2: "",
      address_suburb: "",
      address_state: "",
      address_postcode: "",
      address_country: "",
      other_names: [],
      citizenship_has_other: "no",
      citizenship_countries: "",
      has_other_identity_documents: "no",
      requires_health_examination: "no",
    },
  });

  const { fields: otherNameFields, append: appendOtherName, remove: removeOtherName } = useFieldArray({
    control: form.control,
    name: "other_names",
  });

  useEffect(() => {
    if (!open) {
      setSelectedCrmId(null);
      return;
    }
    if (editingMember) {
      form.reset({
        relationship: editingMember.relationship || "",
        relationship_status: editingMember.relationship_status || "",
        related_applicant_id: editingMember.related_applicant_id || "",
        has_current_passport: editingMember.has_current_passport || "no",
        passport_family_name: editingMember.passport?.family_name || "",
        passport_given_names: editingMember.passport?.given_names || "",
        passport_sex: editingMember.passport?.sex || "",
        passport_dob_day: editingMember.passport?.dob_day || "",
        passport_dob_month: editingMember.passport?.dob_month || "",
        passport_dob_year: editingMember.passport?.dob_year || "",
        has_national_identity_card: editingMember.has_national_identity_card || "no",
        place_of_birth_town: editingMember.place_of_birth?.town_city || "",
        place_of_birth_state: editingMember.place_of_birth?.state_province || "",
        place_of_birth_country: editingMember.place_of_birth?.country || "",
        contact_phone: editingMember.contact?.phone || "",
        address_line_1: editingMember.address?.line_1 || "",
        address_line_2: editingMember.address?.line_2 || "",
        address_suburb: editingMember.address?.suburb || "",
        address_state: editingMember.address?.state || "",
        address_postcode: editingMember.address?.postcode || "",
        address_country: editingMember.address?.country || "",
        other_names: editingMember.other_names || [],
        citizenship_has_other: editingMember.citizenship?.has_other || "no",
        citizenship_countries: editingMember.citizenship?.countries?.join(", ") || "",
        has_other_identity_documents: editingMember.has_other_identity_documents || "no",
        requires_health_examination: editingMember.requires_health_examination || "no",
      });
      if (editingMember.zohoDependentId) {
        setSelectedCrmId(editingMember.zohoDependentId);
      }
    } else {
      form.reset({
        relationship: "",
        relationship_status: "",
        related_applicant_id: "",
        has_current_passport: "no",
        passport_family_name: "",
        passport_given_names: "",
        passport_sex: "",
        passport_dob_day: "",
        passport_dob_month: "",
        passport_dob_year: "",
        has_national_identity_card: "no",
        place_of_birth_town: "",
        place_of_birth_state: "",
        place_of_birth_country: "",
        contact_phone: "",
        address_line_1: "",
        address_line_2: "",
        address_suburb: "",
        address_state: "",
        address_postcode: "",
        address_country: "",
        other_names: [],
        citizenship_has_other: "no",
        citizenship_countries: "",
        has_other_identity_documents: "no",
        requires_health_examination: "no",
      });
      setSelectedCrmId(null);
    }
  }, [editingMember, open]);

  const hasPassport = form.watch("has_current_passport") === "yes";
  const hasCitizenshipOther = form.watch("citizenship_has_other") === "yes";

  const handleSelectCrm = (dep) => {
    setSelectedCrmId(dep.zohoDependentId);
    form.reset({
      relationship: dep.relationship === "child" ? "child" : dep.relationship === "spouse" ? "spouse" : "other_dependent",
      relationship_status: "",
      has_current_passport: "yes",
      passport_family_name: dep.family_name || "",
      passport_given_names: dep.given_names || "",
      passport_sex: dep.gender || "",
      passport_dob_day: dep.birth_day ? String(parseInt(dep.birth_day, 10)) : "",
      passport_dob_month: MONTH_NUM_TO_NAME_NMF[dep.birth_month] || dep.birth_month || "",
      passport_dob_year: dep.birth_year || "",
      has_national_identity_card: "no",
      place_of_birth_town: "",
      place_of_birth_state: "",
      place_of_birth_country: dep.citizenship || "",
      contact_phone: dep.phone || dep.mobile || "",
      address_line_1: dep.address_line_1 || "",
      address_line_2: dep.address_line_2 || "",
      address_suburb: dep.suburb || dep.city || "",
      address_state: dep.state || "",
      address_postcode: dep.postcode || dep.zip || "",
      address_country: dep.country || "",
      other_names: [],
      citizenship_has_other: dep.citizenship ? "yes" : "no",
      citizenship_countries: dep.citizenship || "",
      has_other_identity_documents: "no",
      requires_health_examination: "no",
    });
  };

  const handleClearCrm = () => {
    setSelectedCrmId(null);
    form.reset({
      relationship: "",
      relationship_status: "",
      has_current_passport: "no",
      passport_family_name: "",
      passport_given_names: "",
      passport_sex: "",
      passport_dob_day: "",
      passport_dob_month: "",
      passport_dob_year: "",
      has_national_identity_card: "no",
      place_of_birth_town: "",
      place_of_birth_state: "",
      place_of_birth_country: "",
      contact_phone: "",
      address_line_1: "",
      address_line_2: "",
      address_suburb: "",
      address_state: "",
      address_postcode: "",
      address_country: "",
      other_names: [],
      citizenship_has_other: "no",
      citizenship_countries: "",
      has_other_identity_documents: "no",
      requires_health_examination: "no",
    });
  };

  const handleSubmit = (data) => {
    const needsApplicant = Boolean(partKey) && applicantOptions.length > 0;
    if (needsApplicant && !data.related_applicant_id) {
      form.setError("related_applicant_id", { type: "required", message: "Please choose an applicant" });
      return;
    }
    const relatedApplicant = applicantOptions.find((option) => option.value === data.related_applicant_id);
    const member = {
      relationship: data.relationship,
      relationship_status: data.relationship_status,
      ...(relatedApplicant ? { related_applicant_id: relatedApplicant.value, related_applicant_name: relatedApplicant.label } : {}),
      has_current_passport: data.has_current_passport,
      passport: data.has_current_passport === "yes" ? {
        family_name: data.passport_family_name,
        given_names: data.passport_given_names,
        sex: data.passport_sex,
        dob_day: data.passport_dob_day,
        dob_month: data.passport_dob_month,
        dob_year: data.passport_dob_year,
      } : null,
      has_national_identity_card: data.has_national_identity_card,
      place_of_birth: {
        town_city: data.place_of_birth_town,
        state_province: data.place_of_birth_state,
        country: data.place_of_birth_country,
      },
      contact: {
        phone: data.contact_phone,
      },
      address: {
        line_1: data.address_line_1,
        line_2: data.address_line_2,
        suburb: data.address_suburb,
        state: data.address_state,
        postcode: data.address_postcode,
        country: data.address_country,
      },
      other_names: data.other_names || [],
      citizenship: {
        has_other: data.citizenship_has_other,
        countries: data.citizenship_has_other === "yes"
          ? data.citizenship_countries.split(",").map(c => c.trim()).filter(Boolean)
          : [],
      },
      has_other_identity_documents: data.has_other_identity_documents,
      requires_health_examination: data.requires_health_examination,
      zohoDependentId: selectedCrmId || undefined,
    };
    onSave(member);
    form.reset();
    setSelectedCrmId(null);
  };

  const showCrmSection = !editingMember && availableCrmNonMigrating.length > 0;

  const YesNoRadio = ({ name, label }) => (
    <div>
      <CopyLabel fieldName={name} className="mb-2 block font-medium">{label}</CopyLabel>
      <RadioGroup
        value={form.watch(name)}
        onValueChange={(v) => form.setValue(name, v)}
        className="flex gap-4"
      >
        {["yes", "no"].map((v) => (
          <div key={v} className="flex items-center gap-2">
            <RadioGroupItem value={v} id={`${name}-${v}`} />
            <CopyLabel fieldName={name} htmlFor={`${name}-${v}`} className="font-normal cursor-pointer capitalize">
              <CopyOption fieldName={name}>{v === "yes" ? "Yes" : "No"}</CopyOption>
            </CopyLabel>
          </div>
        ))}
      </RadioGroup>
    </div>
  );

  return (
    <QuestionnaireCopyFieldScope fieldName="members">
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" style={{ backgroundColor: '#FFFFFF' }}>
        <DialogHeader>
          {editingMember ? (
            <QuestionnaireCopyText as={DialogTitle} fieldName="presentation.editDialogTitle">Edit Other Family Member</QuestionnaireCopyText>
          ) : (
            <QuestionnaireCopyText as={DialogTitle} fieldName="presentation.addDialogTitle">Add Other Family Member</QuestionnaireCopyText>
          )}
        </DialogHeader>
        <div className="space-y-6 py-2">

          {/* CRM non-migrating members quick-select */}
          {showCrmSection && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">From your CRM profile</p>
              <div className="space-y-1.5">
                {availableCrmNonMigrating.map((dep) => {
                  const isSelected = selectedCrmId === dep.zohoDependentId;
                  const initials =
                    (dep.given_names?.[0] || "").toUpperCase() +
                    (dep.family_name?.[0] || "").toUpperCase();
                  const relLabel =
                    dep.relationship === "child" ? "Child" :
                    dep.relationship === "spouse" ? "Spouse / Partner" : "Other";
                  const dob = dep.birth_year
                    ? [dep.birth_day ? String(parseInt(dep.birth_day, 10)) : "", MONTH_NUM_TO_NAME_NMF[dep.birth_month] || dep.birth_month || "", dep.birth_year].filter(Boolean).join(" ")
                    : null;

                  return (
                    <button
                      key={dep.zohoDependentId}
                      type="button"
                      onClick={() => isSelected ? handleClearCrm() : handleSelectCrm(dep)}
                      className={`w-full flex items-center gap-3 p-3 rounded-lg border text-left transition-all ${
                        isSelected
                          ? "border-[#4F726B] bg-[#4F726B]/5 ring-1 ring-[#4F726B]"
                          : "border-gray-200 hover:border-[#4F726B]/50 hover:bg-gray-50"
                      }`}
                    >
                      <div className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                        isSelected ? "bg-[#4F726B] text-white" : "bg-gray-100 text-gray-600"
                      }`}>
                        {initials || "?"}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-gray-900 truncate">
                          {dep.given_names} {dep.family_name}
                        </p>
                        <p className="text-xs text-gray-500 truncate">
                          {relLabel}{dob ? ` · DOB: ${dob}` : ""}{dep.citizenship ? ` · ${dep.citizenship}` : ""}
                        </p>
                      </div>
                      {isSelected && <CheckCircle2 className="w-4 h-4 text-[#4F726B] shrink-0" />}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-2 pt-1">
                <div className="flex-1 border-t border-gray-200" />
                <span className="text-xs text-gray-400">or add new person manually</span>
                <div className="flex-1 border-t border-gray-200" />
              </div>
            </div>
          )}

          {/* Relationship */}
          <div className="space-y-4">
            <CopySectionHeading>Relationship</CopySectionHeading>
            <div>
              <CopyLabel fieldName="relationship" className="mb-2 block font-medium">Relationship to Main Applicant <span className="text-red-600">*</span></CopyLabel>
              <Select value={form.watch("relationship")} onValueChange={(v) => form.setValue("relationship", v)}>
                <SelectTrigger><CopySelectValue fieldName="relationship" placeholder="Select relationship..." /></SelectTrigger>
                <SelectContent>
                  {(partKey ? NON_MIGRATING_RELATIONSHIPS.filter((r) => OTHER_FAMILY_PART_RELATIONSHIPS[partKey].includes(r.value)) : NON_MIGRATING_RELATIONSHIPS).map((r) => (
                    <SelectItem key={r.value} value={r.value}><CopyOption fieldName="relationship">{r.label}</CopyOption></SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {form.formState.errors.relationship && (
                <p className="text-sm text-red-600 mt-1">{form.formState.errors.relationship.message}</p>
              )}
            </div>
            {partKey && applicantOptions.length > 0 && (
              <div data-testid="other-family-applicant-select">
                <Label className="mb-2 block font-medium whitespace-pre-line">{applicantQuestion} <span className="text-red-600">*</span></Label>
                <Select value={form.watch("related_applicant_id") || ""} onValueChange={(v) => { form.setValue("related_applicant_id", v); form.clearErrors("related_applicant_id"); }}>
                  <SelectTrigger><SelectValue placeholder="Select applicant..." /></SelectTrigger>
                  <SelectContent>
                    {applicantOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {form.formState.errors.related_applicant_id && (
                  <p className="text-sm text-red-600 mt-1">{form.formState.errors.related_applicant_id.message}</p>
                )}
              </div>
            )}
            <div>
              <CopyLabel fieldName="relationship_status" className="mb-2 block font-medium">Relationship Status</CopyLabel>
              <Select value={form.watch("relationship_status")} onValueChange={(v) => form.setValue("relationship_status", v)}>
                <SelectTrigger><CopySelectValue fieldName="relationship_status" placeholder="Select status..." /></SelectTrigger>
                <SelectContent>
                  {RELATIONSHIP_STATUSES.map((s) => (
                    <SelectItem key={s.value} value={s.value}><CopyOption fieldName="relationship_status">{s.label}</CopyOption></SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Passport */}
          <div className="space-y-4">
            <CopySectionHeading>Passport Details</CopySectionHeading>
            <YesNoRadio name="has_current_passport" label="Does this person have a current passport?" />
            {hasPassport && (
              <div className="space-y-3 pl-4 border-l-2 border-gray-100">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <CopyLabel fieldName="passport_family_name" className="mb-1 block font-medium">Family Name</CopyLabel>
                    <CopyInput fieldName="passport_family_name" {...form.register("passport_family_name")} placeholder="Family name on passport" />
                  </div>
                  <div>
                    <CopyLabel fieldName="passport_given_names" className="mb-1 block font-medium">Given Names</CopyLabel>
                    <CopyInput fieldName="passport_given_names" {...form.register("passport_given_names")} placeholder="Given names on passport" />
                  </div>
                </div>
                <div>
                  <CopyLabel fieldName="passport_sex" className="mb-2 block font-medium">Sex</CopyLabel>
                  <RadioGroup
                    value={form.watch("passport_sex")}
                    onValueChange={(v) => form.setValue("passport_sex", v)}
                    className="flex gap-4"
                  >
                    {["Male", "Female", "Other"].map((g) => (
                      <div key={g} className="flex items-center gap-2">
                        <RadioGroupItem value={g} id={`passport-sex-${g}`} />
                        <CopyLabel fieldName="passport_sex" htmlFor={`passport-sex-${g}`} className="font-normal cursor-pointer"><CopyOption fieldName="passport_sex">{g}</CopyOption></CopyLabel>
                      </div>
                    ))}
                  </RadioGroup>
                </div>
                <div>
                  <CopyLabel fieldName="passport_date_of_birth" className="mb-2 block font-medium">Date of Birth</CopyLabel>
                  <div className="grid grid-cols-3 gap-2">
                    <Select value={form.watch("passport_dob_day")} onValueChange={(v) => form.setValue("passport_dob_day", v)}>
                      <SelectTrigger><SelectValue placeholder="Day" /></SelectTrigger>
                      <SelectContent>{DAYS.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}</SelectContent>
                    </Select>
                    <Select value={form.watch("passport_dob_month")} onValueChange={(v) => form.setValue("passport_dob_month", v)}>
                      <SelectTrigger><SelectValue placeholder="Month" /></SelectTrigger>
                      <SelectContent>{MONTHS.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
                    </Select>
                    <Select value={form.watch("passport_dob_year")} onValueChange={(v) => form.setValue("passport_dob_year", v)}>
                      <SelectTrigger><SelectValue placeholder="Year" /></SelectTrigger>
                      <SelectContent>{YEARS.map((y) => <SelectItem key={y} value={y}>{y}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Identity Documents */}
          <div className="space-y-4">
            <CopySectionHeading>Identity Documents</CopySectionHeading>
            <YesNoRadio name="has_national_identity_card" label="Does this person have a national identity card?" />
            <YesNoRadio name="has_other_identity_documents" label="Does this person have any other identity documents?" />
          </div>

          {/* Place of Birth */}
          <div className="space-y-4">
            <CopySectionHeading>Place of Birth</CopySectionHeading>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <CopyLabel fieldName="place_of_birth_town" className="mb-1 block font-medium">Town or City</CopyLabel>
                <CopyInput fieldName="place_of_birth_town" {...form.register("place_of_birth_town")} placeholder="Town or city" />
              </div>
              <div>
                <CopyLabel fieldName="place_of_birth_state" className="mb-1 block font-medium">State or Province</CopyLabel>
                <CopyInput fieldName="place_of_birth_state" {...form.register("place_of_birth_state")} placeholder="State or province" />
              </div>
            </div>
            <div>
              <CopyLabel fieldName="place_of_birth_country" className="mb-1 block font-medium">Country</CopyLabel>
              <CopyInput fieldName="place_of_birth_country" {...form.register("place_of_birth_country")} placeholder="Country of birth" />
            </div>
          </div>

          {/* Contact Details */}
          <div className="space-y-4">
            <CopySectionHeading>Address and Phone</CopySectionHeading>
            <div>
              <CopyLabel fieldName="contact_phone" className="mb-1 block font-medium">Phone Number</CopyLabel>
              <CopyInput fieldName="contact_phone" {...form.register("contact_phone")} placeholder="Phone number" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <CopyLabel fieldName="address_line_1" className="mb-1 block font-medium">Address Line 1</CopyLabel>
                <CopyInput fieldName="address_line_1" {...form.register("address_line_1")} placeholder="Street address" />
              </div>
              <div>
                <CopyLabel fieldName="address_line_2" className="mb-1 block font-medium">Address Line 2</CopyLabel>
                <CopyInput fieldName="address_line_2" {...form.register("address_line_2")} placeholder="Apartment, unit, etc." />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <CopyLabel fieldName="address_suburb" className="mb-1 block font-medium">Suburb / City</CopyLabel>
                <CopyInput fieldName="address_suburb" {...form.register("address_suburb")} placeholder="Suburb or city" />
              </div>
              <div>
                <CopyLabel fieldName="address_state" className="mb-1 block font-medium">State / Province</CopyLabel>
                <CopyInput fieldName="address_state" {...form.register("address_state")} placeholder="State or province" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <CopyLabel fieldName="address_postcode" className="mb-1 block font-medium">Postcode</CopyLabel>
                <CopyInput fieldName="address_postcode" {...form.register("address_postcode")} placeholder="Postcode" />
              </div>
              <div>
                <CopyLabel fieldName="address_country" className="mb-1 block font-medium">Country</CopyLabel>
                <CopyInput fieldName="address_country" {...form.register("address_country")} placeholder="Country" />
              </div>
            </div>
          </div>

          {/* Other Names */}
          <div className="space-y-4">
            <CopySectionHeading>Other Names / Spellings</CopySectionHeading>
            {otherNameFields.map((field, index) => (
              <div key={field.id} className="grid grid-cols-3 gap-2 items-end">
                <div>
                  <CopyLabel fieldName="other_names.other_name_family_name" className="mb-1 block font-medium text-xs">Family Name</CopyLabel>
                  <CopyInput fieldName="other_names.other_name_family_name" {...form.register(`other_names.${index}.family_name`)} placeholder="Family name" />
                </div>
                <div>
                  <CopyLabel fieldName="other_names.other_name_given_names" className="mb-1 block font-medium text-xs">Given Names</CopyLabel>
                  <CopyInput fieldName="other_names.other_name_given_names" {...form.register(`other_names.${index}.given_names`)} placeholder="Given names" />
                </div>
                <div className="flex gap-1 items-end">
                  <div className="flex-1">
                    <CopyLabel fieldName="other_names.other_name_type" className="mb-1 block font-medium text-xs">Type</CopyLabel>
                    <Select
                      value={form.watch(`other_names.${index}.type`)}
                      onValueChange={(v) => form.setValue(`other_names.${index}.type`, v)}
                    >
                      <SelectTrigger className="text-xs"><CopySelectValue fieldName="other_names.other_name_type" placeholder="Type" /></SelectTrigger>
                      <SelectContent>
                        {OTHER_NAME_TYPES.map((t) => <SelectItem key={t.value} value={t.value}><CopyOption fieldName="other_names.other_name_type">{t.label}</CopyOption></SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <Button type="button" variant="ghost" size="icon" onClick={() => removeOtherName(index)}
                    className="h-9 w-9 text-red-400 hover:text-red-600">
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => appendOtherName({ family_name: "", given_names: "", type: "" })}
              className="text-xs"
            >
              <Plus className="w-3 h-3 mr-1" /> <QuestionnaireCopyText fieldName="other_names.presentation.addLabel">Add Other Name</QuestionnaireCopyText>
            </Button>
          </div>

          {/* Citizenship */}
          <div className="space-y-4">
            <CopySectionHeading>Citizenship</CopySectionHeading>
            <YesNoRadio name="citizenship_has_other" label="Does this person hold citizenship of any other country?" />
            {hasCitizenshipOther && (
              <div>
                <CopyLabel fieldName="citizenship_countries" className="mb-1 block font-medium">Countries (comma-separated)</CopyLabel>
                <CopyInput fieldName="citizenship_countries" {...form.register("citizenship_countries")} placeholder="e.g. India, United Kingdom" />
              </div>
            )}
          </div>

          {/* Health */}
          <div className="space-y-4">
            <CopySectionHeading>Health</CopySectionHeading>
            <YesNoRadio name="requires_health_examination" label="Does this person require a health examination?" />
          </div>

        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}><QuestionnaireCopyText fieldName="presentation.actions.cancel">Cancel</QuestionnaireCopyText></Button>
          <Button
            type="button"
            onClick={form.handleSubmit(handleSubmit)}
            disabled={isSaving}
            className="bg-[#4F726B] hover:bg-[#4F726B] text-white min-w-[120px]"
          >
            {isSaving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              editingMember
                ? <QuestionnaireCopyText fieldName="presentation.actions.edit">Save Changes</QuestionnaireCopyText>
                : <QuestionnaireCopyText fieldName="presentation.actions.confirm">Add Member</QuestionnaireCopyText>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </QuestionnaireCopyFieldScope>
  );
}

export default function NonMigratingMembersPage() {
  const removal = useQuestionnaireRemovalPolicy();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const draftSnap = useSnapshot(draftStore);
  const authSnap = useSnapshot(authStore);
  const { toast } = useToast();
  const { startNavigation } = useNavigationLoading();
  const visaType = getVisaTypeFromPath(pathname);
  const completionPrefix = getNonMigratingCompletionPrefix(visaType);
  const copyRelationshipOption = useQuestionnaireCopy("options", "members.relationship");
  const { page: definitionPage } = useQuestionnaireRemovalContext();
  const otherFamilySettings = definitionPage?.metadata?.otherFamilyParts || null;
  const parts = readOtherFamilyParts(otherFamilySettings);
  const applicantQuestion = otherFamilySettings?.applicantQuestion || OTHER_FAMILY_APPLICANT_QUESTION_DEFAULT;
  const [addPartKey, setAddPartKey] = useState(null);

  const [nmfDialogOpen, setNmfDialogOpen] = useState(false);
  const [editingNmf, setEditingNmf] = useState(null);
  const [deletingNmfId, setDeletingNmfId] = useState(null);
  const [isNmfSaving, setIsNmfSaving] = useState(false);
  const [isNavigating, setIsNavigating] = useState(false);

  const nonMigratingMembers = draftSnap.draft?.non_migrating_members || [];
  const [hasOtherFamily, setHasOtherFamily] = useState(() => {
    const saved = draftSnap.draft?.temporary_work_non_migrating?.has_other_family;
    if (saved === "yes" || saved === "no") return saved;
    return nonMigratingMembers.length > 0 ? "yes" : null;
  });

  const savedOtherFamily = draftSnap.draft?.temporary_work_non_migrating || {};
  const [partAnswers, setPartAnswers] = useState(() => {
    const initial = {};
    Object.entries(OTHER_FAMILY_PART_ANSWER_KEYS).forEach(([key, answerKey]) => {
      const saved = savedOtherFamily[answerKey];
      if (saved === "yes" || saved === "no") initial[key] = saved;
      else if (nonMigratingMembers.some((member) => getPartForRelationship(member.relationship) === key)) initial[key] = "yes";
      else initial[key] = null;
    });
    return initial;
  });
  // The draft can finish loading after this page mounts; fill in saved answers without overwriting edits.
  useEffect(() => {
    setPartAnswers((prev) => {
      const next = { ...prev };
      let changed = false;
      Object.entries(OTHER_FAMILY_PART_ANSWER_KEYS).forEach(([key, answerKey]) => {
        const saved = savedOtherFamily[answerKey];
        if (!next[key] && (saved === "yes" || saved === "no")) { next[key] = saved; changed = true; }
      });
      return changed ? next : prev;
    });
  }, [savedOtherFamily.has_other_family_partner_children, savedOtherFamily.has_other_family_parents_siblings]);

  // Main applicant and spouse/partner only; dependent children are not offered.
  const familyApplicantOptions = (draftSnap.draft?.profiles || [])
    .filter((profile) => profile.relationship === "main_applicant" || profile.relationship === "spouse")
    .map((profile) => ({
      value: profile.id,
      label: [profile.given_names, profile.family_name].filter(Boolean).join(" ").trim() || (profile.relationship === "spouse" ? "Spouse / Partner" : "Main Applicant"),
    }));

  const buildPartsPayload = () => {
    const payload = { has_other_family: parts.some((part) => partAnswers[part.key] === "yes") ? "yes" : "no" };
    parts.forEach((part) => { payload[OTHER_FAMILY_PART_ANSWER_KEYS[part.key]] = partAnswers[part.key] || ""; });
    return payload;
  };

  // CRM dependents state
  const [crmDependents, setCrmDependents] = useState([]);

  useEffect(() => {
    const appIdFromUrl =
      getApplicationIdFromSearchParams(searchParams) ?? getApplicationIdFromPathname(pathname);
    if (appIdFromUrl && appIdFromUrl !== draftSnap.currentApplicationId) {
      draftStore.setApplicationId(appIdFromUrl);
      draftStore.loadDraft(appIdFromUrl);
    }
  }, [searchParams, pathname, draftSnap.currentApplicationId]);

  // Open dialog from sidebar edit link (?editNonMigratingId=...)
  useEffect(() => {
    const editId = searchParams.get("editNonMigratingId");
    if (editId) {
      const member = draftStore.getNonMigratingMember(editId);
      if (member) {
        setEditingNmf(member);
        setNmfDialogOpen(true);
      }
    }
  }, [searchParams]);

  // Fetch CRM dependents
  const fetchCrmDependents = useCallback(async () => {
    const userId = authSnap.user?.id;
    const zohoContactId = authSnap.userProfile?.zohoContactId;
    if (!userId) return;
    try {
      const params = new URLSearchParams({ userId });
      if (zohoContactId) params.set("zohoContactId", zohoContactId);
      const res = await fetch(`/api/intake/dependents?${params.toString()}`);
      const data = await res.json();
      if (data.success) {
        setCrmDependents(data.dependents || []);
      }
    } catch {
      // ignore
    }
  }, [authSnap.user?.id, authSnap.userProfile?.zohoContactId]);

  useEffect(() => {
    fetchCrmDependents();
  }, [fetchCrmDependents]);

  const availableCrmNonMigrating = crmDependents.filter(
    (dep) =>
      dep.isNonMigrating &&
      !nonMigratingMembers.some(
        (m) =>
          (m.zohoDependentId && m.zohoDependentId === dep.zohoDependentId) ||
          (m.passport?.given_names?.toLowerCase() === dep.given_names?.toLowerCase() &&
            m.passport?.family_name?.toLowerCase() === dep.family_name?.toLowerCase())
      )
  );

  const handleAddNmf = async (data) => {
    if (!draftSnap.currentApplicationId) {
      toast({
        title: "Could not save",
        description: "This page is missing the application reference. Go back via your applications list and open the questionnaire again.",
        variant: "destructive",
      });
      return;
    }

    setIsNmfSaving(true);
    try {
      if (editingNmf) {
        const ok = await draftStore.updateNonMigratingMember(editingNmf.id, data);
        if (!ok) {
          toast({
            title: "Could not save",
            description: "We could not sync this member to your draft. Check that you are signed in and try again.",
            variant: "destructive",
          });
          return;
        }
        toast({ title: "Member updated", description: "Other family member has been updated." });
      } else {
        const saved = await draftStore.addNonMigratingMember(data);
        if (!saved) {
          toast({
            title: "Could not save",
            description: "We could not sync this member to your draft. Check that you are signed in and try again.",
            variant: "destructive",
          });
          return;
        }
        toast({ title: "Member added", description: "Other family member has been added." });
      }
      setNmfDialogOpen(false);
      setEditingNmf(null);
    } finally {
      setIsNmfSaving(false);
    }
  };

  const handleEditNmf = (member) => {
    setEditingNmf(member);
    setNmfDialogOpen(true);
  };

  const handleDeleteNmf = async (memberId) => {
    const ok = await draftStore.deleteNonMigratingMember(memberId);
    setDeletingNmfId(null);
    if (!ok) {
      toast({
        title: "Could not remove",
        description: "We could not sync the change to your draft. Check that you are signed in and try again.",
        variant: "destructive",
      });
      return;
    }
    toast({ title: "Member removed", description: "Other family member has been removed." });
  };

  const handlePrevious = () => {
    setIsNavigating(true);
    const prev = getPreviousRoute(pathname, visaType, draftSnap.currentApplicationId, draftSnap.visaContext);
    if (prev) {
      startNavigation(prev);
      router.push(prev);
    }
  };

  const handleContinue = async () => {
    if (parts) {
      if (parts.some((part) => !partAnswers[part.key])) {
        toast({ variant: "destructive", title: "Please answer the questions above before continuing" });
        return;
      }
      const missing = parts.find((part) => partAnswers[part.key] === "yes"
        && !nonMigratingMembers.some((member) => getPartForRelationship(member.relationship) === part.key));
      if (missing) {
        toast({ variant: "destructive", title: "Please add at least one family member", description: missing.heading || undefined });
        return;
      }
      setIsNavigating(true);
      try {
        await draftStore.saveSectionData("temporary_work_non_migrating", buildPartsPayload());
        await draftStore.markPageComplete(completionPrefix, null, false);
        const nextRoute = getNextRoute(pathname, visaType, draftSnap.currentApplicationId, draftSnap.visaContext);
        if (nextRoute) {
          startNavigation(nextRoute);
          router.push(nextRoute);
        }
      } finally {
        setIsNavigating(false);
      }
      return;
    }
    if (!hasOtherFamily && !removal.isRemoved("has_other_family")) {
      toast({ variant: "destructive", title: "Please answer the question above before continuing" });
      return;
    }
    if (hasOtherFamily === "yes" && nonMigratingMembers.length === 0 && !removal.isRemoved("members")) {
      toast({ variant: "destructive", title: "Please add at least one other family member" });
      return;
    }

    setIsNavigating(true);
    try {
      await draftStore.saveSectionData("temporary_work_non_migrating", { has_other_family: hasOtherFamily });
      await draftStore.markPageComplete(completionPrefix, null, false);

      const next = getNextRoute(pathname, visaType, draftSnap.currentApplicationId, draftSnap.visaContext);
      if (next) {
        startNavigation(next);
        router.push(next);
      }
    } finally {
      setIsNavigating(false);
    }
  };

  const handleSaveDraft = async () => {
    if (parts) {
      if (parts.every((part) => !partAnswers[part.key])) {
        toast({ title: "Nothing to save", description: "Please answer the questions first." });
        return;
      }
      setIsNavigating(true);
      try {
        const result = await draftStore.saveSectionData("temporary_work_non_migrating", buildPartsPayload());
        if (result.success) {
          toast({ title: "Draft saved", description: "Your changes have been saved." });
        } else {
          toast({ variant: "destructive", title: "Error", description: result.error || "Failed to save draft" });
        }
      } finally {
        setIsNavigating(false);
      }
      return;
    }
    if (hasOtherFamily === null && !removal.isRemoved("has_other_family")) {
      toast({ title: "Nothing to save", description: "Please answer the question first." });
      return;
    }
    setIsNavigating(true);
    try {
      const result = await draftStore.saveSectionData("temporary_work_non_migrating", { has_other_family: hasOtherFamily });
      if (result.success) {
        toast({ title: "Draft saved", description: "Your changes have been saved." });
      } else {
        toast({ variant: "destructive", title: "Error", description: result.error || "Failed to save draft" });
      }
    } finally {
      setIsNavigating(false);
    }
  };

  const renderMembersBlock = (list, partKey = null, addLabel = "Add Other Family Member") => (
          <>
            {list.length > 0 ? (
              <div className="space-y-3">
                <p className="text-sm font-medium text-gray-700">
                  {list.length} other family member{list.length !== 1 ? "s" : ""} added
                </p>
                {list.map((member) => {
                  const displayName = getNmfDisplayName(member);
                  const isConfirmingDelete = deletingNmfId === member.id;
                  return (
                    <div
                      key={member.id}
                      className="flex items-center gap-4 p-4 border border-gray-200 rounded-xl bg-white hover:border-gray-400 hover:shadow-sm transition-all"
                    >
                      <div className="w-12 h-12 rounded-full bg-gray-50 flex items-center justify-center flex-shrink-0">
                        <UserMinus className="w-6 h-6 text-gray-500" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-semibold text-gray-900 truncate">{displayName}</p>
                          <span className="text-xs px-2 py-0.5 rounded-full border font-medium bg-gray-100 text-gray-700 border-gray-200">
                            Other Family
                          </span>
                          <span className="text-xs px-2 py-0.5 rounded-full border font-medium bg-gray-100 text-gray-700 border-gray-200">
                            {copyRelationshipOption(getNmfRelationshipLabel(member.relationship))}
                          </span>
                          {member.related_applicant_name && (
                            <span className="text-xs px-2 py-0.5 rounded-full border font-medium bg-gray-100 text-gray-700 border-gray-200">
                              For {member.related_applicant_name}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-3 mt-0.5 text-xs text-gray-500">
                          {member.place_of_birth?.country && <span>Born in: {member.place_of_birth.country}</span>}
                          {member.contact?.phone && <span>Phone: {member.contact.phone}</span>}
                          {member.address?.country && <span>Address country: {member.address.country}</span>}
                        </div>
                        {isConfirmingDelete && (
                          <div className="mt-2 flex items-center gap-2 text-xs">
                            <span className="text-red-600 font-medium">Remove this member?</span>
                            <Button type="button" size="sm" variant="destructive" className="h-6 px-2 text-xs"
                              onClick={() => handleDeleteNmf(member.id)}>Yes, remove</Button>
                            <Button type="button" size="sm" variant="outline" className="h-6 px-2 text-xs"
                              onClick={() => setDeletingNmfId(null)}>Cancel</Button>
                          </div>
                        )}
                      </div>
                      {!isConfirmingDelete && (
                        <div className="flex items-center gap-1 flex-shrink-0">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => handleEditNmf(member)}
                            className="h-8 w-8 text-gray-400 hover:text-gray-600 hover:bg-gray-50"
                          >
                            <Pencil className="w-4 h-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => setDeletingNmfId(member.id)}
                            className="h-8 w-8 text-gray-400 hover:text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-center py-8 border-2 border-dashed border-gray-200 rounded-xl">
                <UserMinus className="w-10 h-10 text-gray-200 mx-auto mb-2" />
                <QuestionnaireCopyText as="p" fieldName="members.presentation.emptyMessage" className="text-gray-400 text-sm">No other family members added</QuestionnaireCopyText>
              </div>
            )}

            <Button
              type="button"
              variant="outline"
              onClick={() => { setEditingNmf(null); setAddPartKey(partKey); setNmfDialogOpen(true); }}
              className="w-full border-dashed border-2 border-gray-300/50 text-gray-700 hover:bg-gray-50/50 hover:border-gray-400 h-11"
              data-testid="button-add-non-migrating"
            >
              <Plus className="w-4 h-4 mr-2" />
              <QuestionnaireCopyText fieldName="members.presentation.addLabel">{addLabel}</QuestionnaireCopyText>
            </Button>
          </>
  );

  return (
    <Card className="rounded-2xl shadow-md bg-white">
      <CardHeader>
        <QuestionnaireCopyText as={CardTitle} kind="title" className="text-2xl font-semibold">Other Family</QuestionnaireCopyText>
        <QuestionnaireCopyText as="p" kind="intro" className="text-sm text-gray-600 mt-2">
          Add any non-migrating family members who are not included in this visa application, including children, parents and siblings.
        </QuestionnaireCopyText>
      </CardHeader>
      <CardContent className="space-y-6">
        {parts ? (
          <div className="space-y-8">
            {parts.map((part) => {
              const answer = partAnswers[part.key];
              const list = nonMigratingMembers.filter((member) => getPartForRelationship(member.relationship) === part.key);
              return (
                <div key={part.key} className="space-y-4" data-testid={`other-family-part-${part.key}`}>
                  {part.heading ? <h3 className="text-lg font-semibold text-gray-900 whitespace-pre-line">{part.heading}</h3> : null}
                  <div className="space-y-3">
                    <Label className="text-sm font-medium text-gray-900 whitespace-pre-line">{part.question}</Label>
                    <RadioGroup
                      value={answer || ""}
                      onValueChange={(v) => setPartAnswers((prev) => ({ ...prev, [part.key]: v }))}
                      className="flex items-center gap-6"
                    >
                      <div className="flex items-center space-x-2">
                        <RadioGroupItem value="yes" id={`other-family-${part.key}-yes`} />
                        <Label htmlFor={`other-family-${part.key}-yes`} className="text-sm font-normal cursor-pointer">Yes</Label>
                      </div>
                      <div className="flex items-center space-x-2">
                        <RadioGroupItem value="no" id={`other-family-${part.key}-no`} />
                        <Label htmlFor={`other-family-${part.key}-no`} className="text-sm font-normal cursor-pointer">No</Label>
                      </div>
                    </RadioGroup>
                  </div>
                  {answer === "yes" && renderMembersBlock(list, part.key, part.addLabel)}
                  {answer === "no" && (
                    <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 text-sm text-gray-600">
                      No family members to declare.
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <>
        <div className="space-y-3">
          <QuestionnaireCopyText as={Label} kind="labels" fieldName="has_other_family" className="text-sm font-medium text-gray-900">
            Do you have any non-migrating family members not included in the application, such as a spouse or partner, child, parent or sibling?
          </QuestionnaireCopyText>
          <RadioGroup
            value={hasOtherFamily || ""}
            onValueChange={(v) => setHasOtherFamily(v)}
            className="flex items-center gap-6"
          >
            <div className="flex items-center space-x-2">
              <RadioGroupItem value="yes" id="other-family-yes" />
              <QuestionnaireCopyText as={Label} kind="options" fieldName="has_other_family" htmlFor="other-family-yes" className="text-sm font-normal cursor-pointer">Yes</QuestionnaireCopyText>
            </div>
            <div className="flex items-center space-x-2">
              <RadioGroupItem value="no" id="other-family-no" />
              <QuestionnaireCopyText as={Label} kind="options" fieldName="has_other_family" htmlFor="other-family-no" className="text-sm font-normal cursor-pointer">No</QuestionnaireCopyText>
            </div>
          </RadioGroup>
        </div>

        {!removal.isRemoved("members") && hasOtherFamily === "yes" && renderMembersBlock(nonMigratingMembers, null)}

        {hasOtherFamily === "no" && (
          <div className="bg-gray-50 border border-gray-200 rounded-lg p-4 text-sm text-gray-600">
            No other family members to declare.
          </div>
        )}

          </>
        )}

        <FormNavigation
          onPrev={handlePrevious}
          onNext={handleContinue}
          onSave={handleSaveDraft}
          loading={isNavigating}
          saveLabel="Save draft"
          nextLabel="Continue"
        />
      </CardContent>

      <NonMigratingMemberDialog
        open={nmfDialogOpen}
        onClose={() => { setNmfDialogOpen(false); setEditingNmf(null); }}
        onSave={handleAddNmf}
        editingMember={editingNmf}
        availableCrmNonMigrating={availableCrmNonMigrating}
        isSaving={isNmfSaving}
        partKey={parts ? (editingNmf ? getPartForRelationship(editingNmf.relationship) : addPartKey) : null}
        applicantOptions={parts ? familyApplicantOptions : []}
        applicantQuestion={applicantQuestion}
      />
    </Card>
  );
}
