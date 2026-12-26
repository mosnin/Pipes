import type { Metadata } from "next";
import { EditorWorkspace } from "@/components/editor/EditorWorkspace";

type Props = { params: Promise<{ systemId: string }>; searchParams: Promise<{ assistant?: string }> };

export const metadata: Metadata = { title: "Workflow editor" };

export default async function SystemEditorPage({ params, searchParams }: Props) {
  const { systemId } = await params;
  const { assistant } = await searchParams;
  return <EditorWorkspace systemId={systemId} assistant={typeof assistant === "string" ? assistant.slice(0, 160) : undefined} />;
}
