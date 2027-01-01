"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { SettingsSection, SettingsShell } from "@/components/settings/SettingsShell";
import { FactList } from "@/components/settings/fact-list";
import { CodeSnippet, useOrigin } from "@/components/connections/code-snippet";
import { useIntro } from "@/lib/onboarding";

const LOOP: { title: string; mono: boolean; body: string }[] = [
  { title: "list_workflows", mono: true, body: "Find the workflow to run. get_workflow shows its steps before you commit to it." },
  { title: "start_run", mono: true, body: "Start a run with the workflow id and any input, such as the ticket being handled. Fabric1 returns the first step." },
  { title: "Do the step", mono: false, body: "Follow the step's instructions and its definition of done, using the skills and connections it names." },
  { title: "complete_step", mono: true, body: "Report the outcome and what the step produced. Fabric1 returns the next step, or tells you the run is waiting for approval or finished." },
  { title: "Repeat", mono: false, body: "Keep doing and completing steps until the run is completed. get_current_step picks a run back up after a break." }
];

export function ConnectAgentView({ skills = [], base, org }: { base: string; org?: string; skills?: Array<{ name: string; description: string }> }): ReactNode {
  useIntro("agents");
  const origin = useOrigin();
  const mcpUrl = `${origin || "https://fabric1.si"}/api/mcp`;
  const [slug, setSlug] = useState(org ?? "");
  const valid = /^[a-z][a-z0-9-]*[a-z0-9]$/.test(slug);
  const gateway = base + "/" + (valid ? encodeURIComponent(slug) : "{organization}");

  return (
    <SettingsShell
      title="Connect an agent"
      description="Give an agent access to design systems, run evaluations or claim individual tasks. Start with the narrowest scope it needs."
    >
      <SettingsSection title="Admetos MCP" description={org ? "This address follows the organization you selected in Accounts. Switch workspaces to change it." : "Install Fabric1 in your Admetos organization, then sign in to Fabric1 once to establish membership. Enter the slug from your organization URL."}>
        <div className="flex flex-col gap-3">
          {!org && <Input value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase().trim())} maxLength={80}
            aria-label="Organization slug" placeholder="Organization slug" autoComplete="off" aria-invalid={Boolean(slug) && !valid} />}
          {slug && !valid && <p className="t-caption text-ink-2">Use the slug only, with lowercase letters, numbers and internal hyphens.</p>}
          <CodeSnippet label="Organization gateway" code={gateway} />
          <p className="t-caption text-ink-2">
            Search with <code>admetos_search</code> and call <code>pipes_list_systems</code> through <code>admetos_call</code>.
            Append <code>/all</code> for clients that require every tool up front. The gateway checks organization policy on each call.
          </p>
        </div>
      </SettingsSection>
      <SettingsSection title="Direct MCP" description="Connect over Streamable HTTP. Choose a smaller tool list to reduce context use. Token permissions apply to every profile.">
        <div className="flex flex-col gap-3">
          <CodeSnippet label="All available tools" code={mcpUrl} />
          <CodeSnippet label="Discovery" code={mcpUrl + "?profile=guide"} />
          <CodeSnippet label="Task workers" code={mcpUrl + "?profile=worker"} />
          <CodeSnippet label="State verification" code={mcpUrl + "?profile=states"} />
          <CodeSnippet label="System studio" code={mcpUrl + "?profile=studio"} />
          <CodeSnippet label="System designers" code={mcpUrl + "?profile=designer"} />
        </div>
      </SettingsSection>

      <SettingsSection
        title="Sign in with OAuth"
        description="Claude, ChatGPT and Cursor only need the URL. Add Fabric1 as a custom connector or MCP server in the client's settings, sign in when it asks, and approve access to this workspace."
      >
        <div className="flex flex-col gap-3">
          <CodeSnippet label="Claude Code" code={`claude mcp add --transport http pipes ${mcpUrl}`} />
          <p className="t-caption text-ink-3">
            Clients find the sign-in flow on their own through <span className="t-mono-hash text-ink-2">/.well-known/oauth-authorization-server</span>.
          </p>
        </div>
      </SettingsSection>

      <SettingsSection
        title="Or use an API token"
        description={
          <>
            For clients without OAuth, scripts and CI. Create a token on{" "}
            <Link href="/settings/tokens" className="t-link text-ink-2">
              API tokens
            </Link>{" "}
            and send it with every request.
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <CodeSnippet label="Request header" code="Authorization: Bearer <token>" />
          <p className="t-caption-medium mt-1 text-ink">Capabilities to grant the token</p>
          <Card>
            <FactList
              facts={[
                { label: <span className="t-mono-hash text-ink">systems:read</span>, value: <span className="text-ink-2">Find workflows and read their steps</span> },
                { label: <span className="t-mono-hash text-ink">runs:read</span>, value: <span className="text-ink-2">Read runs and the current step</span> },
                { label: <span className="t-mono-hash text-ink">runs:write</span>, value: <span className="text-ink-2">Start runs and complete steps</span> },
                { label: <span className="t-mono-hash text-ink">memory:read</span>, value: <span className="text-ink-2">Search what the workflow learned on earlier runs</span> },
                { label: <span className="t-mono-hash text-ink">memory:write</span>, value: <span className="text-ink-2">Optional. Remember facts for later runs, and forget them</span> },
                {
                  label: <span className="t-mono-hash text-ink">systems:write</span>,
                  value: <span className="text-ink-2">Broad design and execution access, including evaluation and refinement</span>
                },
                {
                  label: <span className="t-mono-hash text-ink">connections:secrets</span>,
                  value: <span className="text-ink-2">Optional. Receive connection credentials with each step</span>
                }
              ]}
            />
          </Card>
        </div>
      </SettingsSection>

      <SettingsSection title="The run loop" description="Every agent follows the same loop, whatever the workflow. Fabric1 keeps the record of what happened.">
        <Card>
          <ol className="flex flex-col">
            {LOOP.map((item, index) => (
              <li key={item.title} className="flex gap-4 border-t border-hairline px-4 py-3 first:border-t-0">
                <span className="t-mono-hash w-[20px] shrink-0 pt-[1px] tabular text-ink-3">{index + 1}</span>
                <div className="flex min-w-0 flex-col gap-1">
                  <span className={item.mono ? "t-mono-hash text-ink" : "t-body-strong text-ink"}>{item.title}</span>
                  <span className="t-body text-ink-2">{item.body}</span>
                </div>
              </li>
            ))}
          </ol>
        </Card>
      </SettingsSection>

      <SettingsSection title="Agent kit" description="Local plugins for Codex and Claude Code, a Node client and a standard I/O bridge. Add a scoped grant in your launcher.">
        <div className="flex flex-wrap items-center gap-4">
          <a className="t-link text-ink" href="/api/skills?kit=agent" download>Download agent kit</a>
          <a className="t-link text-ink" href="https://docs.admetos.si/pipes/mcp">Connection guide</a>
        </div>
      </SettingsSection>
      {skills.length ? (
        <SettingsSection title="Skills" action={<a className="t-link text-ink" href="/api/skills" download>Download all (.zip)</a>} description="Unzip a folder into your agent’s skills directory, or call list_skills and get_skill to load a procedure on demand. Clients with a prompt picker show each skill as a prompt.">
          <Card>
            <FactList facts={skills.map((s) => ({ label: <a className="t-link t-mono-hash text-ink" href={"/api/skills?name=" + encodeURIComponent(s.name)} download>{s.name}</a>, value: <span className="text-ink-2">{s.description}</span> }))} />
          </Card>
        </SettingsSection>
      ) : null}
    </SettingsShell>
  );
}
