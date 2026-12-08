"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { type Density } from "@/components/data/table";
import { RelativeTime } from "@/components/ledger/relative-time";
import { Button, IconButton } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { Group, GroupList, GroupRow, GroupSkeleton, MetaPill, useGroupState } from "@/components/ui/group-list";
import { Add, Agents, Archive, ArrowCounterclockwise, Bot, Checkmark, Clock, DocumentArrowRight, Edit, Flowchart, More, NumberSymbol, Star, Tag } from "@/components/ui/icon";
import { Field, Input, SearchInput, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { GreetingBand, StartCard } from "@/components/ui/greeting-band";
import { SectionTitle } from "@/components/ui/panel";
import { useIntro } from "@/lib/onboarding";
import { apiErrorMessage } from "@/components/shell/api-error";
import { PlanNote } from "@/components/shell/plan-note";
import { useBillingStatus } from "@/components/shell/use-billing-status";
import { cn } from "@/lib/utils";
import { MorphArrow } from "@/components/micro/morph-arrow";
import { useSweepTo } from "@/lib/sweep";

type LibraryRow = { id: string; name: string; description: string; createdAt: string; updatedAt: string; archivedAt?: string; createdBy: string; favorite: boolean; tags: string[]; lastOpenedAt?: string };
type LibraryPayload = { rows: LibraryRow[]; recent: LibraryRow[]; favorites: LibraryRow[]; availableTags: string[] };
type Template = { id: string; title: string; category: string; useCase: string; complexity: string };
type Status = "active" | "favorites" | "archived";
type SortKey = "recent_activity" | "name" | "created" | "updated";
type CreateMode = "blank" | "ai" | "import" | null;

const SORTS: Array<{ value: SortKey; label: string }> = [
  { value: "recent_activity", label: "Recent activity" },
  { value: "updated", label: "Last updated" },
  { value: "created", label: "Date created" },
  { value: "name", label: "Name" }
];

async function postJson<T = any>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return res.json();
}

const ts = (value?: string) => (value ? new Date(value).getTime() : undefined);

export function DashboardClient({ initialLibrary, firstName }: { initialLibrary: LibraryPayload; firstName?: string }): ReactNode {
  const router = useRouter();
  // Opening a workflow you just made is a scene change, so it gets the sweep.
  const sweepTo = useSweepTo();
  const [library, setLibrary] = useState<LibraryPayload>(initialLibrary);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<Status>("active");
  const [sort, setSort] = useState<SortKey>("recent_activity");
  const [selectedTag, setSelectedTag] = useState("");
  const [density, setDensity] = useState<Density>("comfortable");
  const [loading, setLoading] = useState(false);
  const [createMode, setCreateMode] = useState<CreateMode>(null);
  const [tagTarget, setTagTarget] = useState<LibraryRow | null>(null);
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [renameTarget, setRenameTarget] = useState<LibraryRow | null>(null);
  const billing = useBillingStatus();
  const toast = useToast();
  const groups = useGroupState("workflows");
  useIntro("workflows");
  // Unknown until the plan loads: leave AI drafting open and let the server answer.
  const aiAllowed = billing ? billing.entitlements.aiGeneration : true;

  const refreshLibrary = useCallback(async (input?: { q?: string; tag?: string }) => {
    setLoading(true);
    const params = new URLSearchParams({ status, sort });
    const q = input?.q ?? query;
    const tag = input?.tag ?? selectedTag;
    if (q) params.set("q", q);
    if (tag) params.set("tag", tag);
    const res = await fetch(`/api/library?${params.toString()}`);
    const data = await res.json();
    if (data.ok) setLibrary(data.data);
    setLoading(false);
  }, [query, selectedTag, sort, status]);

  useEffect(() => { void refreshLibrary(); }, [status, sort]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const timer = setTimeout(() => { void refreshLibrary(); }, 220);
    return () => clearTimeout(timer);
  }, [query, selectedTag]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    fetch("/api/templates").then((r) => r.json()).then((d) => setTemplates(d.data ?? [])).catch(() => setTemplates([]));
  }, []);

  const rows = useMemo(() => library.rows.filter((row) => (status === "archived" ? !!row.archivedAt : !row.archivedAt)), [library.rows, status]);
  const filtering = query.trim().length > 0 || selectedTag !== "";
  const emptyVariant = loading || rows.length > 0 ? null : filtering || status !== "active" ? "filtered" : "never";

  const toggleFavorite = async (row: LibraryRow) => {
    const data = await postJson("/api/library", { action: "favorite", systemId: row.id, favorite: !row.favorite }).catch(() => null);
    if (!data?.ok) toast(apiErrorMessage(data, "That favorite did not save. Try again."));
    void refreshLibrary();
  };
  const setArchived = async (row: LibraryRow, archived: boolean) => {
    const data = await postJson(`/api/systems/${row.id}`, { action: archived ? "archive" : "restore" }).catch(() => null);
    if (!data?.ok) toast(apiErrorMessage(data, archived ? "The workflow could not be archived." : "The workflow could not be restored."));
    void refreshLibrary();
  };
  const launchTemplate = async (templateId: string) => {
    const data = await postJson(`/api/templates/${templateId}/instantiate`, {}).catch(() => null);
    if (data?.ok) sweepTo(`/systems/${data.data.systemId}`);
    else toast(apiErrorMessage(data, "That template could not be opened."));
  };
  const clearFilters = () => {
    setQuery("");
    setSelectedTag("");
    setStatus("active");
  };

  const favorites = status === "archived" ? [] : rows.filter((row) => row.favorite);
  const others = status === "active" ? rows.filter((row) => !row.favorite) : status === "archived" ? rows : [];
  const othersTitle = status === "archived" ? "Archived" : "Workflows";
  const empty = emptyVariant ? <SystemsEmpty variant={emptyVariant} onClear={clearFilters} onNew={() => setCreateMode("blank")} /> : undefined;
  const dense = density === "compact";
  const renderRow = (row: LibraryRow) => (
    <GroupRow
      key={row.id}
      dense={dense}
      muted={!!row.archivedAt}
      href={`/systems/${row.id}`}
      lead={
        <IconButton label={row.favorite ? "Remove from favorites" : "Add to favorites"} size="sm" onClick={() => toggleFavorite(row)}>
          <Star fill={row.favorite ? "currentColor" : "none"} className={cn("size-[16px]", row.favorite ? "text-ink" : "text-ink-4")} />
        </IconButton>
      }
      title={row.name}
      meta={
        <>
          <TagList tags={row.tags} />
          <span className="min-w-0 truncate text-[12px] text-faint max-md:hidden">{row.description || "No description yet"}</span>
        </>
      }
      right={
        <>
          <RelativeTime at={ts(row.updatedAt)} className="max-sm:hidden" />
          <RowActions row={row} onRename={() => setRenameTarget(row)} onTags={() => setTagTarget(row)} onArchive={(archived) => setArchived(row, archived)} />
        </>
      }
    />
  );

  return (
    <div className="flex flex-col">
      <div className="max-w-[1100px] px-6 pt-5 max-[980px]:px-4">
        <GreetingBand name={firstName}>Every workflow your team and agents follow, versioned and ready to open.</GreetingBand>

        <section aria-labelledby="start-heading" className="mb-8">
          <SectionTitle>
            <span id="start-heading">Start something</span>
          </SectionTitle>
          <div className="grid gap-3 sm:grid-cols-3">
            <StartCard palette="sky" icons={[Flowchart, Add, Bot]} title="New workflow" body="An empty canvas. Add steps, tools and approvals." onClick={() => setCreateMode("blank")} />
            <StartCard palette="bloom" icons={[Agents, Flowchart, Bot]} title="Draft with AI" body="Describe the work and Pipes drafts the steps." hint={aiAllowed ? undefined : "Builder"} onClick={() => setCreateMode("ai")} />
            <StartCard palette="lagoon" icons={[DocumentArrowRight, Flowchart, Checkmark]} title="Import a schema" body="Bring a pipes_schema_v1 document from anywhere." onClick={() => setCreateMode("import")} />
          </div>
        </section>

        {/* The list's band: every control on one line over a hairline, scrolling sideways on a phone rather than stacking. */}
        <div role="toolbar" aria-label="Workflow list" className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
          <SearchInput
            aria-label="Filter workflows"
            placeholder="Filter by name, description or tag"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onClear={() => setQuery("")}
            className="min-w-45 flex-1 lg:max-w-75"
          />
          <div className="-mx-1 flex min-w-0 max-w-full flex-1 items-center gap-2 overflow-x-auto px-1 max-sm:basis-full [scrollbar-width:none]">
            <Segmented<Status>
              label="Which workflows"
              size="sm"
              value={status}
              onValueChange={setStatus}
              options={[
                { value: "active", label: "Active" },
                { value: "favorites", label: "Favorites" },
                { value: "archived", label: "Archived" }
              ]}
            />
            {library.availableTags.length > 0 ? (
              <div className="w-33 shrink-0">
                <Select
                  size="sm"
                  aria-label="Tag"
                  value={selectedTag || "__all"}
                  onValueChange={(value) => setSelectedTag(value === "__all" ? "" : value)}
                  options={[{ value: "__all", label: "All tags" }, ...library.availableTags.map((tag) => ({ value: tag, label: tag }))]}
                />
              </div>
            ) : null}
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <div className="w-37 shrink-0">
                <Select size="sm" aria-label="Sort" value={sort} onValueChange={(value) => setSort(value as SortKey)} options={SORTS} />
              </div>
              <Segmented<Density>
                className="hidden lg:flex"
                label="Row density"
                size="sm"
                value={density}
                onValueChange={setDensity}
                options={[
                  { value: "comfortable", label: "Comfortable" },
                  { value: "compact", label: "Compact" }
                ]}
              />
            </div>
          </div>
        </div>
      </div>

      <GroupList state={groups} hiddenLabels={{ favorites: "Favorites", workflows: "Workflows", archived: "Archived", templates: "Templates" }} className="pt-3">
        {loading && rows.length === 0 ? (
          <GroupSkeleton rows={4} />
        ) : (
          <>
            {/* Favorites leads, so the workflows you keep coming back to sit at the top. */}
            <Group id="favorites" title="Favorites" count={favorites.length} state={groups} empty={status === "favorites" ? empty : undefined}>
              {favorites.map(renderRow)}
            </Group>
            {status !== "favorites" ? (
              <Group id={status === "archived" ? "archived" : "workflows"} title={othersTitle} count={others.length} state={groups} onAdd={status === "active" ? () => setCreateMode("blank") : undefined} addLabel="New workflow" empty={empty ?? (favorites.length ? "Every workflow here is a favorite" : undefined)}>
                {others.map(renderRow)}
              </Group>
            ) : null}
          </>
        )}
        <Group
          id="templates"
          title="Start from a template"
          state={groups}
          note={
            <Link href="/templates" className="text-muted-foreground transition-colors duration-150 hover:text-foreground">
              All templates
            </Link>
          }
          empty={templates === null ? "Loading templates" : "No templates are available yet"}
        >
          {(templates ?? []).slice(0, 4).map((template) => (
            <GroupRow
              key={template.id}
              title={template.title}
              meta={
                <>
                  <MetaPill>{template.category}</MetaPill>
                  <MetaPill>{template.complexity}</MetaPill>
                </>
              }
              right={
                <Button variant="secondary" size="sm" onClick={() => launchTemplate(template.id)}>
                  Use template
                </Button>
              }
            />
          ))}
        </Group>
      </GroupList>

      <CreateSystemDialog
        mode={createMode}
        aiAllowed={aiAllowed}
        plan={billing?.plan}
        onClose={() => setCreateMode(null)}
        onCreated={(systemId) => sweepTo(`/systems/${systemId}`)}
      />
      <RenameDialog
        row={renameTarget}
        onClose={() => setRenameTarget(null)}
        onSaved={(name) => {
          setRenameTarget(null);
          toast(`Renamed to ${name}`);
          void refreshLibrary();
        }}
      />
      <TagsDialog row={tagTarget} onClose={() => setTagTarget(null)} onSaved={() => { setTagTarget(null); void refreshLibrary(); }} />
    </div>
  );
}

function TagList({ tags }: { tags: string[] }): ReactNode {
  if (tags.length === 0) return null;
  return (
    <>
      {tags.slice(0, 3).map((tag) => (
        <MetaPill key={tag} mono>
          {tag}
        </MetaPill>
      ))}
      {tags.length > 3 ? <span className="shrink-0 text-[12px] text-faint">+{tags.length - 3}</span> : null}
    </>
  );
}

function RowActions({ row, onRename, onTags, onArchive }: { row: LibraryRow; onRename: () => void; onTags: () => void; onArchive: (archived: boolean) => void }): ReactNode {
  return (
    <span className="inline-flex items-center gap-1">
      <Button asChild variant="secondary" size="xs">
        <Link href={`/systems/${row.id}`} className="group/arrow">
          Open
          <MorphArrow className="-mr-0.5" />
        </Link>
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton label={`More actions for ${row.name}`} size="sm">
            <More className="size-[16px]" />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-[200px]">
          <DropdownMenuItem onSelect={onRename}>
            <Edit />
            Rename
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onTags}>
            <NumberSymbol />
            Edit tags
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {row.archivedAt ? (
            <DropdownMenuItem onSelect={() => onArchive(false)}>
              <ArrowCounterclockwise />
              Restore
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => onArchive(true)}>
              <Archive />
              Archive
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
}

function SystemsEmpty({ variant, onClear, onNew }: { variant: "never" | "filtered"; onClear: () => void; onNew: () => void }): ReactNode {
  if (variant === "never") {
    return (
      <EmptyState
        className="py-8"
        icon={Flowchart}
        variant="never"
        title="No workflows yet"
        body="A workflow is what your agents follow: steps, tools, approvals and loops, saved with every version."
        action={
          <Button variant="primary" size="md" onClick={onNew}>
            <Add />
            Create your first workflow
          </Button>
        }
      />
    );
  }
  return (
    <EmptyState
      className="py-8"
      variant="filtered"
      title="No workflows match these filters"
      body="Try a different search, tag or view."
      action={
        <Button variant="secondary" size="md" onClick={onClear}>
          Clear filters
        </Button>
      }
    />
  );
}

const CREATE_COPY: Record<Exclude<CreateMode, null>, { title: string; description: string; action: string }> = {
  blank: { title: "New workflow", description: "Start from an empty canvas. You can add steps, tools and approvals next.", action: "Create workflow" },
  ai: { title: "Draft a workflow with AI", description: "Describe the workflow. Pipes drafts the steps and opens it for you to review and edit.", action: "Draft and open" },
  import: { title: "Import a workflow", description: "Paste a pipes_schema_v1 document exported from Pipes or written by an agent.", action: "Import workflow" }
};

function CreateSystemDialog({
  mode,
  aiAllowed,
  plan,
  onClose,
  onCreated
}: {
  mode: CreateMode;
  aiAllowed: boolean;
  plan?: string;
  onClose: () => void;
  onCreated: (systemId: string) => void;
}): ReactNode {
  const [name, setName] = useState("");
  const [prompt, setPrompt] = useState("");
  const [schema, setSchema] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!mode) return;
    setError(null);
    setBusy(false);
  }, [mode]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (mode === "blank") {
        const data = await postJson("/api/systems", { name: name.trim() || "Untitled workflow" });
        if (data.ok) return onCreated(data.data.systemId);
        setError(apiErrorMessage(data, "The workflow could not be created."));
      } else if (mode === "ai") {
        const draft = await postJson("/api/ai/generate-system", { prompt });
        if (!draft.ok) {
          setError(apiErrorMessage(draft, "The draft could not be generated."));
          return;
        }
        const committed = await postJson("/api/ai/generate-system", { commit: true, draft: draft.data });
        if (committed.ok) return onCreated(committed.data.systemId);
        setError(apiErrorMessage(committed, "The draft could not be saved."));
      } else if (mode === "import") {
        const data = await postJson("/api/import/system", { schema, mode: "new" });
        if (data.ok && data.data.ok) return onCreated(data.data.systemId);
        setError(data.data?.diagnostics?.[0]?.message ?? apiErrorMessage(data, "That document is not a valid pipes_schema_v1 workflow."));
      }
    } finally {
      setBusy(false);
    }
  };

  const copy = mode ? CREATE_COPY[mode] : null;
  const aiBlocked = mode === "ai" && !aiAllowed;
  const canSubmit = mode === "blank" || (mode === "ai" && aiAllowed && prompt.trim().length > 0) || (mode === "import" && schema.trim().length > 0);

  return (
    <Dialog open={mode !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="form">
        {copy ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (canSubmit && !busy) void submit();
            }}
          >
            <DialogHeader>
              <DialogTitle>{copy.title}</DialogTitle>
              <DialogDescription>{copy.description}</DialogDescription>
            </DialogHeader>
            <DialogBody className="flex flex-col gap-3">
              {mode === "blank" ? (
                <Field label="Name" htmlFor="new-system-name">
                  <Input id="new-system-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Customer refund review" />
                </Field>
              ) : null}
              {aiBlocked ? (
                <PlanNote title="Drafting with AI is on the Builder plan">
                  {plan ? `This workspace is on the ${plan} plan. ` : null}You can still start blank, import a schema or use a template.
                </PlanNote>
              ) : null}
              {mode === "ai" ? (
                <Field label="What should this workflow do?" htmlFor="ai-prompt" hint="Mention the steps, tools, approvals and when it should loop or stop.">
                  <Textarea id="ai-prompt" autoFocus={!aiBlocked} disabled={aiBlocked} rows={5} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Triage incoming support tickets, draft a reply, and ask a person to approve refunds over $100." />
                </Field>
              ) : null}
              {mode === "import" ? (
                <Field label="Schema" htmlFor="import-schema">
                  <Textarea id="import-schema" autoFocus rows={8} className="t-mono-hash" value={schema} onChange={(e) => setSchema(e.target.value)} placeholder='{ "version": "pipes_schema_v1", ... }' />
                </Field>
              ) : null}
              {error ? (
                <p role="alert" className="t-caption text-critical-text">
                  {error}
                </p>
              ) : null}
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={!canSubmit || busy}>
                {busy ? "Working" : copy.action}
              </Button>
            </DialogFooter>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function TagsDialog({ row, onClose, onSaved }: { row: LibraryRow | null; onClose: () => void; onSaved: () => void }): ReactNode {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setValue(row?.tags.join(", ") ?? "");
    setError(null);
  }, [row]);
  return (
    <Dialog open={row !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="form">
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            if (!row) return;
            const data = await postJson("/api/library", { action: "tags", systemId: row.id, tags: value.split(",").map((t) => t.trim()).filter(Boolean) }).catch(() => null);
            if (data?.ok) return onSaved();
            setError(apiErrorMessage(data, "The tags did not save. Try again."));
          }}
        >
          <DialogHeader>
            <DialogTitle>Edit tags</DialogTitle>
            <DialogDescription>{row ? `Tags help you find ${row.name} later. Separate them with commas.` : null}</DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-3">
            <Field label="Tags" htmlFor="workflow-tags">
              <Input id="workflow-tags" autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder="support, refunds" />
            </Field>
            {error ? (
              <p role="alert" className="t-caption text-critical-text">
                {error}
              </p>
            ) : null}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm">
              Save tags
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RenameDialog({ row, onClose, onSaved }: { row: LibraryRow | null; onClose: () => void; onSaved: (name: string) => void }): ReactNode {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(row?.name ?? "");
    setDescription(row?.description ?? "");
    setError(null);
    setBusy(false);
  }, [row]);

  const trimmed = name.trim();

  return (
    <Dialog open={row !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="form">
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            if (!row || !trimmed || busy) return;
            setBusy(true);
            setError(null);
            const data = await postJson(`/api/systems/${row.id}`, { action: "rename", name: trimmed, description: description.trim() }).catch(() => null);
            if (data?.ok) return onSaved(trimmed);
            setError(apiErrorMessage(data, "The workflow could not be renamed."));
            setBusy(false);
          }}
        >
          <DialogHeader>
            <DialogTitle>Rename workflow</DialogTitle>
            <DialogDescription>The name and description show on the dashboard, in runs and to agents reading it.</DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-3">
            <Field label="Name" htmlFor="rename-workflow-name">
              <Input id="rename-workflow-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Description" htmlFor="rename-workflow-description" hint="Optional. One line on what it does.">
              <Textarea id="rename-workflow-description" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
            {error ? (
              <p role="alert" className="t-caption text-critical-text">
                {error}
              </p>
            ) : null}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={!trimmed || busy}>
              {busy ? "Saving" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
