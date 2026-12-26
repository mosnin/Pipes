import type { Metadata } from "next";
import { listSkills } from "@/lib/skills/catalog";
import { PublicWorkspace } from "./workspace";
import "./sample.css";

export const metadata: Metadata = {
  title: "Systems workspace preview",
  description: "Inspect nested systems, test feedback and compare simulated behavior. Run sample teams and their workflows."
};

export default function PreviewPage() {
  return <PublicWorkspace skills={listSkills().map(({ name, description }) => ({ name, description }))} />;
}
