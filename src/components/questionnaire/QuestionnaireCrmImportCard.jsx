"use client";

import { useCallback, useState } from "react";
import { useSnapshot } from "valtio";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { authStore } from "@/stores/authStore";
import { useToast } from "@/hooks/use-toast";
import { buildCrmImportValues } from "@/lib/questionnaires/crmImport";

/* "Import details" card. Fills the page from the CRM record named by page.metadata.crmImport.source;
 * the client reviews the values before continuing (nothing is saved until they press Save/Continue). */
export function QuestionnaireCrmImportCard({ config, form }) {
  const authSnap = useSnapshot(authStore);
  const { toast } = useToast();
  const [isImporting, setIsImporting] = useState(false);

  const handleImport = useCallback(async () => {
    const userId = authSnap.user?.id;
    setIsImporting(true);
    try {
      let dependents = [];
      if (userId) {
        const params = new URLSearchParams({ userId });
        if (authSnap.userProfile?.zohoContactId) params.set("zohoContactId", authSnap.userProfile.zohoContactId);
        try {
          const res = await fetch(`/api/intake/dependents?${params.toString()}`);
          const data = await res.json();
          if (data?.success && Array.isArray(data.dependents)) dependents = data.dependents;
        } catch (error) {
          console.warn("Could not load CRM dependents for import:", error);
        }
      }
      const values = buildCrmImportValues(config.source, dependents);
      if (!values || Object.keys(values).length === 0) {
        toast({
          title: "No spouse details found",
          description: "We could not find a spouse/partner record to import.",
          variant: "destructive",
        });
        return;
      }
      Object.entries(values).forEach(([key, value]) => form.setValue(key, value, { shouldDirty: true }));
      toast({
        title: "Details imported",
        description: "Please review the imported spouse/partner information before continuing.",
      });
    } finally {
      setIsImporting(false);
    }
  }, [authSnap.user?.id, authSnap.userProfile?.zohoContactId, config.source, form, toast]);

  return (
    <div
      className="flex flex-col gap-3 rounded-lg border border-primary/20 bg-primary/5 p-4 sm:flex-row sm:items-center sm:justify-between"
      data-testid="questionnaire-crm-import"
    >
      <div>
        <p className="text-sm font-semibold text-primary">{config.title || "Import existing details"}</p>
        <p className="text-sm text-gray-600">{config.description || "Prefill this page from the connected record."}</p>
      </div>
      <Button type="button" variant="outline" onClick={handleImport} disabled={isImporting} className="w-full sm:w-auto">
        <Download className="mr-2 h-4 w-4" />
        {isImporting ? "Importing..." : config.buttonLabel || "Import details"}
      </Button>
    </div>
  );
}
