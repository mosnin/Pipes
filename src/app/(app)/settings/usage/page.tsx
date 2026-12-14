import { redirect } from "next/navigation";

/** Usage lives on Billing now, beside the plan it is measured against. */
export default function UsageSettingsPage() {
  redirect("/settings/billing");
}
