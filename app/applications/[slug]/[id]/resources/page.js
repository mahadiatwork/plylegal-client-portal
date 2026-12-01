"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import { useParams } from "next/navigation";
import { useSnapshot } from "valtio";
import { applicationsStore } from "@/stores/applicationsStore";
import { authStore } from "@/stores/authStore";
import { AppHeader } from "@/components/AppHeader";
import { MatterWorkspaceHeader } from "@/components/MatterWorkspaceHeader";
import { auth } from "@/lib/firebase";
import { DEFAULT_TEMPLATE_CATEGORIES, loadResourcePageData } from "@/lib/resourcePageData";
import { compareResourceItems } from "@/lib/resourceOrdering";
import { getResourceLinkUrl, getResourceViewerUrl } from "@/lib/resourceAccess";
import { ResourceNoteViewer } from "@/components/ResourceNoteViewer";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import {
  BookOpen,
  Briefcase,
  CalendarDays,
  CircleHelp,
  FileText,
  Folder,
  Globe2,
  GraduationCap,
  Link as LinkIcon,
  ListChecks,
  Landmark,
  ScrollText,
  ShieldCheck,
  Search,
  ArrowLeft,
  ExternalLink,
  Building2,
  CheckSquare,
  Users,
} from "lucide-react";

const CATEGORY_ICONS = {
  folder: Folder,
  guide: BookOpen,
  policy: ShieldCheck,
  link: LinkIcon,
  file: FileText,
  note: ScrollText,
  shield: ShieldCheck,
  government: Building2,
  checklist: ListChecks,
  briefcase: Briefcase,
  education: GraduationCap,
  people: Users,
  calendar: CalendarDays,
  globe: Globe2,
  info: CircleHelp,
  legal: Landmark,
  scale: Landmark,
};

function getCategoryIcon(name = "", iconKey = "") {
  const n = name.toLowerCase();
  if (n.includes("government") || n.includes("visa process")) return Building2;
  if (n.includes("document") || n.includes("evidence")) return Folder;
  if (n.includes("requirement")) return FileText;
  if (n.includes("policy") || n.includes("information")) return ShieldCheck;
  if (n.includes("template") || n.includes("form")) return FileText;
  return CATEGORY_ICONS[iconKey] || Folder;
}

function normalizeTemplateCategories(categories) {
  const source = Array.isArray(categories)
    ? categories
    : DEFAULT_TEMPLATE_CATEGORIES;

  return source
    .map((category) => ({
      name: String(category?.name || "").trim(),
      icon: String(category?.icon || "folder").trim() || "folder",
      description: String(category?.description || "").trim(),
    }))
    .filter((category) => category.name);
}

function getItemType(item) {
  if (item.type) return item.type;
  if (item.kind === "file") return "File";
  if (item.kind === "note") return "Note";
  if (item.kind === "link") return "Link";
  if (String(item.name || "").toLowerCase().includes("guide")) return "Guide";
  if (String(item.name || "").toLowerCase().includes("checklist")) return "Checklist";
  return "Guide";
}

function ResourceTypePill({ type }) {
  const t = String(type || "").toLowerCase();
  const pill = t === "guide"
    ? { label: "Guide", icon: BookOpen, className: "bg-[#E3EDFF] text-[#2160C5]" }
    : t === "link"
      ? { label: "Link", icon: LinkIcon, className: "bg-[#E5F5EC] text-[#176446]" }
      : t === "checklist"
        ? { label: "Checklist", icon: CheckSquare, className: "bg-[#F1E6FF] text-[#7435BB]" }
        : t === "file"
          ? { label: "File", icon: FileText, className: "bg-[#FBEFDE] text-[#8C5D22]" }
          : { label: "Note", icon: ScrollText, className: "bg-[#EFF2F4] text-[#516679]" };
  const Icon = pill.icon;

  return (
    <span className={`inline-flex min-w-[96px] items-center justify-center gap-2 rounded-md px-2.5 py-1 text-sm font-medium ${pill.className}`}>
      <Icon className="h-4 w-4 shrink-0" />
      {pill.label}
    </span>
  );
}

function ResourceOverviewItem({ item, categoryName, onSelectCategory }) {
  const viewerUrl = item.kind === "file" ? getResourceViewerUrl(item) : "";
  const linkUrl = item.kind === "link" ? getResourceLinkUrl(item) : "";
  const className = "group flex h-9 w-full items-center gap-3 text-left";
  const content = (
    <div className="flex min-w-0 items-center gap-6">
      <ResourceTypePill type={item.type} />
      <span className="truncate text-sm font-medium text-[#203F46] transition-colors group-hover:text-[#0D5A49]">
        {item.name}
      </span>
    </div>
  );

  if (item.kind === "note") {
    return (
      <Dialog>
        <DialogTrigger asChild>
          <button type="button" className={className} aria-label={`Read ${item.name || "note"}`}>
            {content}
          </button>
        </DialogTrigger>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{item.name || "Note"}</DialogTitle>
            <DialogDescription className="sr-only">Resource note</DialogDescription>
          </DialogHeader>
          {item.description && item.description !== item.noteText && (
            <p className="text-sm text-slate-600">{item.description}</p>
          )}
          {item.noteHtml || item.noteText ? (
            <ResourceNoteViewer
              sanitizedHtml={item.noteHtml}
              fallbackText={item.noteText}
              previewText={item.notePreviewText}
              initiallyExpanded
            />
          ) : (
            <p className="text-sm text-slate-600">No note content is available yet.</p>
          )}
        </DialogContent>
      </Dialog>
    );
  }

  if (item.kind === "link" && !linkUrl) {
    return <div className={className} title="Link is not available yet">{content}</div>;
  }

  return viewerUrl || linkUrl ? (
    <a href={viewerUrl || linkUrl} target="_blank" rel="noopener noreferrer" className={className} aria-label={`${viewerUrl ? "View" : "Open"} ${item.name}`}>
      {content}
    </a>
  ) : (
    <button type="button" onClick={() => onSelectCategory(categoryName)} className={className}>
      {content}
    </button>
  );
}

function getCategorySurface(name = "") {
  const normalizedName = String(name).toLowerCase();
  if (normalizedName.includes("government") || normalizedName.includes("visa process")) return "bg-[#E7F2EE] text-[#195A48]";
  if (normalizedName.includes("document") || normalizedName.includes("evidence")) return "bg-[#E8EFFF] text-[#214D98]";
  if (normalizedName.includes("requirement")) return "bg-[#F0E6FD] text-[#3E317E]";
  if (normalizedName.includes("policy") || normalizedName.includes("important information")) return "bg-[#FBF0DF] text-[#65563B]";
  if (normalizedName.includes("template") || normalizedName.includes("form")) return "bg-[#FBE6E6] text-[#37475C]";
  return "bg-[#E9F3ED] text-[#174D42]";
}

const DEFAULT_CATEGORY_DESCRIPTIONS = {
  "visa process and government information": "Information about the Subclass 482 visa process and links to government resources.",
  "documents and evidence": "Guides, checklists and examples to help you prepare and upload your documents.",
  "key requirements": "Information about the main requirements for your Subclass 482 application.",
  "our policies and important information": "Information about working with Ply Legal.",
  "templates and forms": "Templates to help you prepare your documents.",
};

export default function ResourcesPage() {
  const params = useParams();
  const [isLoading, setIsLoading] = useState(true);
  const [template, setTemplate] = useState(null);
  const [items, setItems] = useState([]);
  const [resourcesLoading, setResourcesLoading] = useState(true);
  const [resourcesError, setResourcesError] = useState("");
  const [selectedCategoryName, setSelectedCategoryName] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");

  const applicationsSnap = useSnapshot(applicationsStore);
  const authSnap = useSnapshot(authStore);

  const appId = params.id;
  const slug = params.slug;
  const application = applicationsSnap.applications.find((app) => app.id === appId);

  const loadResources = useCallback(async () => {
    if (!appId) {
      setItems([]);
      setTemplate(null);
      setResourcesLoading(false);
      return;
    }

    try {
      setResourcesLoading(true);
      setResourcesError("");

      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        throw new Error("Missing authentication token");
      }

      const data = await loadResourcePageData({ appId, slug, idToken });
      setTemplate(data.template);
      setItems(data.items);
    } catch (error) {
      console.error("Error loading resources:", error);
      setResourcesError("We could not load your resources. Please refresh the page or contact Ply Legal.");
    } finally {
      setResourcesLoading(false);
    }
  }, [appId, slug]);

  useEffect(() => {
    const loadData = async () => {
      try {
        if (!authSnap.isAuthenticated && !authSnap.user) {
          await authStore.checkSession();
        }

        const userId = authSnap.user?.id;
        if (!userId) {
          setIsLoading(false);
          return;
        }

        if (applicationsSnap.applications.length === 0) {
          await applicationsStore.loadApplications(userId);
        }

        await loadResources();
      } catch (error) {
        console.error("Error loading data:", error);
        setResourcesLoading(false);
      } finally {
        setIsLoading(false);
      }
    };

    loadData();
  }, [appId, authSnap.isAuthenticated, authSnap.user?.id, applicationsSnap.applications.length, loadResources]);

  // Grouped categories
  const categories = useMemo(() => {
    const categoryMap = new Map();

    const normalizedCats = normalizeTemplateCategories(template?.categories);
    const catList = normalizedCats.length > 0 ? normalizedCats : [
      { name: "Visa process and government information", icon: "government" },
      { name: "Documents and evidence", icon: "folder" },
      { name: "Key requirements", icon: "file" },
      { name: "Our policies and important information", icon: "policy" },
      { name: "Templates and forms", icon: "file" },
    ];

    catList.forEach((cat) => {
      const key = cat.name.toLowerCase();
      categoryMap.set(key, {
        name: cat.name,
        icon: cat.icon,
        description: cat.description || DEFAULT_CATEGORY_DESCRIPTIONS[key] || `Resources for ${cat.name}.`,
        items: [],
      });
    });

    // If we have actual items from db
    items.forEach((item) => {
      if (item.status && item.status !== "active") return;
      const catName = String(item.category || "").trim() || "Visa process and government information";
      const key = catName.toLowerCase();

      if (!categoryMap.has(key)) {
        categoryMap.set(key, {
          name: catName,
          icon: "folder",
          description: DEFAULT_CATEGORY_DESCRIPTIONS[key] || `Resources for ${catName}.`,
          items: [],
        });
      }

      categoryMap.get(key).items.push({
        ...item,
        type: getItemType(item),
      });
    });

    return Array.from(categoryMap.values());
  }, [template?.categories, items]);

  // Selected Category
  const selectedCategory = useMemo(() => {
    if (!selectedCategoryName) return null;
    return categories.find((c) => c.name.toLowerCase() === selectedCategoryName.toLowerCase()) || null;
  }, [categories, selectedCategoryName]);

  // Filtered items
  const filteredCategoryItems = useMemo(() => {
    if (!selectedCategory) return [];
    return selectedCategory.items.filter((item) => {
      const matchesSearch = !searchQuery ||
        item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (item.description && item.description.toLowerCase().includes(searchQuery.toLowerCase()));
      const matchesType = typeFilter === "all" || item.type?.toLowerCase() === typeFilter.toLowerCase();
      return matchesSearch && matchesType;
    });
  }, [selectedCategory, searchQuery, typeFilter]);

  if (isLoading || !application) {
    return (
      <div className="flex min-h-screen flex-col bg-[#E6E8FA]">
        <AppHeader />
        <div className="flex flex-1 items-center justify-center p-8">
          <div className="rounded-xl border border-[#E8E6E2] bg-[#FCFBF8] p-8 text-center shadow-sm">
            <div className="text-sm font-medium text-[#5A6C73]">Loading resources...</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#E6E8FA]">
      <AppHeader />
      <MatterWorkspaceHeader
        application={application}
        appId={appId}
        slug={slug}
        onCurrentTabClick={() => {
          setSelectedCategoryName(null);
          setSearchQuery("");
          setTypeFilter("all");
        }}
      />

      <main className="flex-1 px-3 py-3 sm:px-5 sm:py-4 lg:px-8">
        <div className="mx-auto w-full max-w-[1608px]">
          {/* ========================================================= */}
          {/* PAGE 6: CATEGORY DETAIL VIEW                              */}
          {/* ========================================================= */}
          {selectedCategory ? (
            <div className="rounded-xl border border-[#E8E6E2] bg-[#FCFBF8] p-5 shadow-[0_2px_5px_rgba(40,54,60,0.035)] sm:p-8">
              {/* Back to all categories */}
              <div className="mb-4">
                <button
                  type="button"
                  onClick={() => setSelectedCategoryName(null)}
                  className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-slate-500 hover:text-slate-900 transition-colors"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Back to all categories</span>
                </button>
              </div>

              {/* Category Header Card */}
              <div className="mb-6 flex items-start gap-4 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#EEF7F2] text-[#244D42]">
                  {(() => {
                    const Icon = getCategoryIcon(selectedCategory.name, selectedCategory.icon);
                    return <Icon className="h-6 w-6" />;
                  })()}
                </div>
                <div>
                  <h2 className="font-serif text-2xl font-bold text-slate-900">
                    {selectedCategory.name}
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    {selectedCategory.description}
                  </p>
                </div>
              </div>

              {/* Resource Detail Cards List */}
              <div className="space-y-3">
                {filteredCategoryItems.map((item) => {
                  const isLink = item.kind === "link";
                  const isFile = item.kind === "file";
                  const viewerUrl = isFile ? getResourceViewerUrl(item) : "";
                  const actionUrl = isLink ? getResourceLinkUrl(item) : viewerUrl;

                  return (
                    <div
                      key={item.id || item.name}
                      className="flex flex-col gap-4 rounded-2xl border border-slate-200/90 bg-white p-5 sm:flex-row sm:items-center sm:justify-between shadow-sm transition hover:shadow-md"
                    >
                      <div className="flex items-start gap-4 min-w-0 flex-1">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                          {isLink ? <LinkIcon className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-bold text-slate-900 truncate">
                              {item.name}
                            </h3>
                            <ResourceTypePill type={item.type} />
                          </div>

                          {item.description && (
                            <p className="mt-1 text-sm text-slate-600 leading-relaxed">
                              {item.description}
                            </p>
                          )}

                          {isFile && !viewerUrl && (
                            <p className="mt-2 text-sm text-slate-600">Document preview is not available yet.</p>
                          )}

                          {isLink && !actionUrl && (
                            <p className="mt-2 text-sm text-slate-600">Link is not available yet.</p>
                          )}

                          {item.kind === "note" && (item.noteHtml || item.noteText) && (
                            <div className="mt-3">
                              <ResourceNoteViewer
                                sanitizedHtml={item.noteHtml}
                                fallbackText={item.noteText}
                                previewText={item.notePreviewText}
                              />
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Action Button */}
                      <div className="shrink-0 flex justify-end">
                        {isLink && actionUrl ? (
                          <a
                            href={actionUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50 hover:text-slate-950"
                          >
                            <span>Open link</span>
                            <ExternalLink className="h-3.5 w-3.5 text-slate-600" />
                          </a>
                        ) : actionUrl ? (
                          <a
                            href={actionUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50 hover:text-slate-950"
                          >
                            <span>View</span>
                          </a>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            /* ========================================================= */
            /* PAGE 5: RESOURCES OVERVIEW GRID                           */
            /* ========================================================= */
            <div className="rounded-xl border border-[#E8E6E2] bg-[#FCFBF8] px-5 py-5 shadow-[0_2px_5px_rgba(40,54,60,0.035)] sm:px-10">
              {/* Header & Controls */}
              <div className="mb-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h2 className="font-serif text-2xl font-bold tracking-tight text-[#113E37] sm:text-[30px]">
                    Resources
                  </h2>
                  <p className="mt-2 text-sm leading-6 text-[#627177] sm:text-base">
                    Useful information, guides and templates to help you with your Subclass 482 application.
                  </p>
                </div>

                <div className="flex w-full items-center gap-4 sm:w-auto">
                  {/* Search bar */}
                  <div className="relative w-full sm:w-[334px]">
                    <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#174D42]" />
                    <input
                      type="text"
                      placeholder="Search resources..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="h-12 w-full rounded-[9px] border border-[#D8DCDD] bg-white py-2 pl-12 pr-4 text-sm text-[#173F46] shadow-[0_1px_2px_rgba(20,45,50,0.04)] placeholder:text-[#78858A] focus:border-[#244D42] focus:outline-none focus:ring-2 focus:ring-[#244D42]/15"
                    />
                  </div>

                  {/* Filter dropdown */}
                  <select
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value)}
                    className="h-12 min-w-[150px] rounded-[9px] border border-[#D8DCDD] bg-white px-4 text-sm font-semibold text-[#29454A] shadow-[0_1px_2px_rgba(20,45,50,0.04)] focus:border-[#244D42] focus:outline-none focus:ring-2 focus:ring-[#244D42]/15"
                  >
                    <option value="all">All types</option>
                    <option value="guide">Guide</option>
                    <option value="link">Link</option>
                    <option value="checklist">Checklist</option>
                    <option value="file">File</option>
                    <option value="note">Note</option>
                  </select>
                </div>
              </div>

              {/* Category Cards Stack */}
              <div className="space-y-3">
                {resourcesError || resourcesLoading || items.length === 0 ? (
                  <p className="rounded-lg border border-[#E4E2DD] bg-white p-6 text-sm text-slate-600" role={resourcesError ? "alert" : "status"}>
                    {resourcesError || (resourcesLoading ? "Loading resources..." : "No resources have been published yet.")}
                  </p>
                ) : categories.map((category) => {
                  const Icon = getCategoryIcon(category.name, category.icon);
                  const displayItems = category.items.slice(0, 4);

                  return (
                    <div
                      key={category.name}
                      className="overflow-hidden rounded-[10px] border border-[#E4E2DD] bg-[#FDFCF9] transition-colors hover:bg-white"
                    >
                      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,40%)_minmax(0,1fr)_auto]">
                        {/* Left Category Info */}
                        <div className="flex items-center border-b border-[#E4E2DD] px-4 py-5 lg:border-b-0 lg:border-r lg:py-4">
                          <div className="flex items-center gap-6">
                            <div className={`flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-full ${getCategorySurface(category.name)}`}>
                              <Icon className="h-10 w-10" strokeWidth={2.1} />
                            </div>
                            <div>
                              <h3 className="font-serif text-base font-semibold leading-tight text-[#143F46] sm:text-lg">
                                {category.name}
                              </h3>
                              <p className="mt-1 text-sm leading-snug text-[#627177]">
                                {category.description}
                              </p>
                            </div>
                          </div>
                        </div>

                        {/* Middle Items Preview */}
                        <div className="flex items-center px-5 py-2 sm:px-6">
                          <div className="w-full divide-y divide-[#E8E6E2]">
                            {displayItems.map((item) => (
                              <ResourceOverviewItem
                                key={item.id || item.name}
                                item={item}
                                categoryName={category.name}
                                onSelectCategory={setSelectedCategoryName}
                              />
                            ))}
                          </div>
                        </div>

                        {/* Right Action */}
                        <div className="flex justify-end self-start p-4">
                          <button
                            type="button"
                            onClick={() => setSelectedCategoryName(category.name)}
                            className="inline-flex min-w-[148px] items-center justify-center rounded-md border border-[#B8C3C6] bg-white px-5 py-3 text-sm font-semibold text-[#1A3D45] transition hover:bg-[#F4F6F0] hover:text-[#103F37]"
                          >
                            <span>View all</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
