import type { Metadata } from "next";
import { NoticeSettingsPage } from "@/components/business/noticesPage";

export const metadata: Metadata = { title: "Notification settings · dYna Business" };

export default function Page() {
  return <NoticeSettingsPage />;
}
