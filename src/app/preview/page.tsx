import type { Metadata } from "next";
import { accessCatalog } from "@/lib/mcp/tools";
import { assignmentBook } from "@/lib/skills/assignments";
import { listSkills } from "@/lib/skills/catalog";
import { PublicWorkspace } from "./workspace";
import "./sample.css";

export const metadata: Metadata = {
  title: "Systems workspace preview",
  description: "Inspect nested systems, test feedback and compare simulated behavior. Run sample teams and their workflows."
};

export default function PreviewPage() {
  return <PublicWorkspace book={assignmentBook()} catalog={accessCatalog()} skills={listSkills().map(({ name, description }) => ({ name, description }))} />;
}
