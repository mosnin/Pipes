import { LiveCloud } from "@/components/cloud/data";
import { EvaluationsView } from "@/components/cloud/evaluations";

export const metadata = { title: "Evaluations" };
export default function Page() {
  return <LiveCloud><div className="cloud"><EvaluationsView /></div></LiveCloud>;
}
