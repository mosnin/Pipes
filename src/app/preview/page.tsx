import type { Metadata } from "next";
import { WorkflowPreview } from "./workflow-preview";

export const metadata: Metadata = {
  title: "Workflow preview",
  description: "Explore a sample Fabric1 workflow as a graph, a table, or a simulated run."
};

export default function PreviewPage() {
  return <WorkflowPreview />;
}
