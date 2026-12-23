import type { Metadata } from "next";
import LoginView from "@/components/auth/LoginView";

export const metadata: Metadata = {
  title: "Log in · dYna",
};

export default function LoginPage() {
  return <LoginView />;
}
