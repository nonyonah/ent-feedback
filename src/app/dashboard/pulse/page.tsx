import { notFound } from "next/navigation";
import { features } from "@/lib/features";

export const instant = false;
export default function Page() {
  if (!features.pulse) notFound();
  return null;
}
