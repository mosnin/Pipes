import type { Metadata } from "next";
import { listSkills } from "@/lib/skills/catalog";
import { PublicWorkspace } from "./workspace";
import "./sample.css";

export const metadata: Metadata = {
  title: "Systems workspace preview",
  description: "Explore a workflow, build a reusable system, compare simulations and run a sample team."
};

export default function PreviewPage() {
  return <PublicWorkspace skills={listSkills().map(({ name, description }) => ({ name, description }))} />;
}
