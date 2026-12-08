import { notFound, redirect } from "next/navigation";
import { locateObject } from "@/lib/admetos/events-contract";

type Props = { params: Promise<{ kind: string; id: string }> };

/**
 * The object URLs the Admetos manifest declares where the real page needs more than the id (an
 * approval step lives on its run). The page it opens checks workspace access.
 */
export default async function ObjectPage({ params }: Props) {
  const { kind, id } = await params;
  const path = locateObject(kind, id);
  if (!path) notFound();
  redirect(path);
}
