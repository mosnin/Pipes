import { redirect } from "next/navigation";

/** The organization map was removed: a workflow's editor shows what it touches. */
export default function MapPage() {
  redirect("/dashboard");
}
