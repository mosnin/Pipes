"use client";

import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { useToast } from "@/components/ui/toast";
import { SettingsShell } from "@/components/settings/SettingsShell";
import { Group, GroupList, GroupRow, GroupSkeleton, MetaPill, useGroupState } from "@/components/ui/group-list";
import { request } from "@/components/connections/request";
import { useIntro } from "@/lib/onboarding";
import { HoldConfirm } from "@/components/micro/hold-confirm";
import { BandHeader } from "@/components/ui/greeting-band";
import { Bot, Key, PlugConnected } from "@/components/ui/icon";

type ConnectionType = "mcp" | "http" | "skill";

type Connection = {
  id: string;
  name: string;
  type: ConnectionType;
  url: string;
  description?: string;
  headerName?: string;
  hasSecret: boolean;
  secretPreview?: string;
  createdAt: string;
};

/** The list's groups, one per kind of connection. */
const GROUP_TITLE: Record<ConnectionType, string> = {
  mcp: "MCP servers",
  http: "HTTP APIs",
  skill: "Skills",
};

const URL_HINT: Record<ConnectionType, string> = {
  mcp: "The server's Streamable HTTP address.",
  http: "The API's base address.",
  skill: "Where the skill lives, or its name if your agents already have it.",
};

const URL_PLACEHOLDER: Record<ConnectionType, string> = {
  mcp: "https://mcp.example.com/mcp",
  http: "https://api.example.com/v1",
  skill: "https://github.com/acme/skills/triage",
};

export function ConnectionsView(): ReactNode {
  const toast = useToast();
  const [connections, setConnections] = useState<Connection[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const groups = useGroupState("connections");
  useIntro("connections", () => setCreating(true));

  const load = useCallback(async () => {
    const res = await request<Connection[]>("/api/connections");
    if (res.ok) {
      setConnections(res.data);
      setLoadError(null);
    } else setLoadError(res.message);
    setLoaded(true);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <SettingsShell
      title="Connections"
      description="The MCP servers, APIs and skills your workflow steps call. A step names the connections it needs, and the agent running it receives them with the step."
      banner={
        <BandHeader palette="lagoon" title="Connections" icons={[PlugConnected, Key, Bot]}>
          The MCP servers, APIs and skills your workflow steps call. A step names the connections it needs, and the agent running it receives them with the step.
        </BandHeader>
      }
      actions={
        <Button variant="primary" size="sm" onClick={() => setCreating(true)}>
          New connection
        </Button>
      }
    >
      {loadError ? (
        <Banner role="critical" title="Connections could not be loaded">
          {loadError}
        </Banner>
      ) : null}

      <div className="flex flex-col gap-3">
        {loaded && connections.length === 0 && !loadError ? (
          <Card>
            <EmptyState art="apps"
              title="No connections yet"
              body="Add the MCP servers and APIs your steps use, so every agent that runs them gets the same address and credentials."
              className="py-8"
            />
          </Card>
        ) : (
          <GroupList state={groups} hiddenLabels={GROUP_TITLE} bleed flush aria-label="Connections" className="mb-2">
            {!loaded ? (
              <GroupSkeleton rows={3} />
            ) : (
              (Object.keys(GROUP_TITLE) as ConnectionType[]).map((type) => {
                const rows = connections.filter((c) => c.type === type);
                return (
                  <Group key={type} id={type} title={GROUP_TITLE[type]} count={rows.length} state={groups} onAdd={() => setCreating(true)} addLabel="New connection">
                    {rows.map((c) => (
                      <GroupRow
                        key={c.id}
                        title={c.name}
                        meta={
                          <>
                            {c.hasSecret ? <MetaPill mono>{c.headerName ? `${c.headerName}: ${c.secretPreview ?? "stored"}` : c.secretPreview ?? "Secret stored"}</MetaPill> : null}
                            <span className="t-mono-hash min-w-0 truncate text-faint" title={c.url}>
                              {c.url}
                            </span>
                          </>
                        }
                        right={
                          <HoldConfirm
                            label="Delete"
                            confirmedLabel="Deleted"
                            question={`Delete ${c.name}? Steps that name it stop receiving it, and its stored secret is destroyed. Runs already in progress keep what they were given.`}
                            onConfirm={async () => {
                              const res = await request(`/api/connections?id=${encodeURIComponent(c.id)}`, { method: "DELETE" });
                              if (!res.ok) {
                                toast(res.message, { tone: "error" });
                                return;
                              }
                              toast(`${c.name} deleted`);
                              await load();
                            }}
                          />
                        }
                      />
                    ))}
                  </Group>
                );
              })
            )}
          </GroupList>
        )}
        <p className="t-caption max-w-[90ch] text-ink-3">
          Secrets are encrypted at rest and never shown again. Agents receive
          them only with a token that holds the{" "}
          <span className="t-mono-hash text-ink-2">connections:secrets</span>{" "}
          capability.
        </p>
      </div>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent size="form">
          <CreateConnectionForm
            onCreated={async (connection) => {
              setCreating(false);
              toast(`${connection.name} added`);
              await load();
            }}
            onCancel={() => setCreating(false)}
          />
        </DialogContent>
      </Dialog>

    </SettingsShell>
  );
}

/**
 * The create form lives inside the dialog's content so closing the dialog
 * unmounts it, and a half-typed secret never survives into the next attempt.
 */
function CreateConnectionForm({
  onCreated,
  onCancel,
}: {
  onCreated: (c: Connection) => void | Promise<void>;
  onCancel: () => void;
}): ReactNode {
  const id = useId();
  const [type, setType] = useState<ConnectionType>("mcp");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");
  const [headerName, setHeaderName] = useState("Authorization");
  const [secret, setSecret] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    const res = await request<Connection>("/api/connections", {
      method: "POST",
      body: {
        name,
        type,
        url,
        description: description || undefined,
        headerName: secret ? headerName : undefined,
        secret: secret || undefined,
      },
    });
    setBusy(false);
    if (res.ok) await onCreated(res.data);
    else setError(res.message);
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <DialogHeader>
        <DialogTitle>New connection</DialogTitle>
        <DialogDescription>
          Something a step calls while it runs.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="flex flex-col gap-4">
        {error ? <Banner role="critical">{error}</Banner> : null}
        <div className="flex flex-col gap-1.5">
          <span id={`${id}-type`} className="t-caption-medium text-ink">
            Type
          </span>
          <Segmented<ConnectionType>
            label="Connection type"
            value={type}
            onValueChange={setType}
            options={[
              { value: "mcp", label: "MCP server" },
              { value: "http", label: "HTTP API" },
              { value: "skill", label: "Skill" },
            ]}
            className="self-start"
          />
        </div>
        <Field
          label="Name"
          htmlFor={`${id}-name`}
          hint="What steps and people will call it."
        >
          <Input
            id={`${id}-name`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Linear"
            autoComplete="off"
          />
        </Field>
        <Field label="URL" htmlFor={`${id}-url`} hint={URL_HINT[type]}>
          <Input
            id={`${id}-url`}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={URL_PLACEHOLDER[type]}
            className="font-mono"
            autoComplete="off"
            spellCheck={false}
          />
        </Field>
        <Field
          label="Description"
          htmlFor={`${id}-description`}
          hint="Optional. When a step should use it."
        >
          <Textarea
            id={`${id}-description`}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="min-h-[72px]"
            placeholder="Create and update issues in the Support team."
          />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <Field
            label="Header"
            htmlFor={`${id}-header`}
            hint="Where the secret is sent."
          >
            <Input
              id={`${id}-header`}
              value={headerName}
              onChange={(e) => setHeaderName(e.target.value)}
              className="font-mono"
              autoComplete="off"
              spellCheck={false}
            />
          </Field>
          <Field
            label="Secret"
            htmlFor={`${id}-secret`}
            hint="Optional. Encrypted, and never shown again."
          >
            <Input
              id={`${id}-secret`}
              type="password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              autoComplete="new-password"
              placeholder="API key or token"
            />
          </Field>
        </div>
      </DialogBody>
      <DialogFooter className="pt-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant="primary"
          size="sm"
          loading={busy}
          disabled={!name.trim() || !url.trim()}
        >
          Add connection
        </Button>
      </DialogFooter>
    </form>
  );
}
