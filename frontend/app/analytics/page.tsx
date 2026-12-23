import { redirect } from "next/navigation";

/** This page is a popup now; the address keeps working. */
export default function Page() {
  redirect("/new?panel=analytics");
}
