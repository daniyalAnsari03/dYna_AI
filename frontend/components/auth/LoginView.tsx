"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ApprovalPreview, ReorderPreview } from "@/components/home/SitePreviews";
import { LogoText } from "@/components/ui/Logo";
import ThemeSwitch from "@/components/ui/ThemeSwitch";
import { firstPage, inApp, onLoginReturn, openLogin, returnAddress } from "@/lib/nativeApp";
import {
  getSupabaseBrowserClient,
  isSupabaseConfigured,
} from "@/lib/supabase/client";
import { GitHubMark, GoogleMark } from "./BrandMarks";

type Mode = "signin" | "signup";
type OAuthProvider = "google" | "github";

const CONFIGURED = isSupabaseConfigured();

/** Turns the common Supabase auth errors into plain words. */
function plainAuthError(message: string): string {
  const normalized = message.toLowerCase();
  if (normalized.includes("invalid login credentials")) {
    return "Incorrect email or password.";
  }
  if (normalized.includes("email not confirmed")) {
    return "Confirm your email address before signing in.";
  }
  if (
    normalized.includes("already registered") ||
    normalized.includes("already exists")
  ) {
    return "An account with this email already exists.";
  }
  if (normalized.includes("password should be at least")) {
    return "Use a password with at least 6 characters.";
  }
  if (normalized.includes("unable to validate email")) {
    return "Enter a valid email address.";
  }
  if (normalized.includes("rate limit")) {
    return "Too many attempts. Wait a moment and try again.";
  }
  return message;
}

export default function LoginView() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [oauthLoading, setOauthLoading] = useState<OAuthProvider | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const busy = submitting || oauthLoading !== null;
  const createMode = mode === "signup";

  // in the Android app the browser gives the Google or GitHub login back here
  useEffect(() => onLoginReturn((path) => window.location.assign(path)), []);

  function switchMode() {
    setMode(createMode ? "signin" : "signup");
    setError(null);
    setNotice(null);
  }

  async function handleOAuth(provider: OAuthProvider) {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setError(null);
    setNotice(null);
    setOauthLoading(provider);
    try {
      const app = inApp();
      const { data, error: oauthError } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: returnAddress(window.location.origin),
          skipBrowserRedirect: app,
        },
      });
      if (oauthError) {
        setError(plainAuthError(oauthError.message));
      } else if (app && data.url) {
        await openLogin(data.url);
      }
    } finally {
      setOauthLoading(null);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("Authentication is not configured yet.");
      return;
    }

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setError("Enter your email and password.");
      return;
    }

    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      if (createMode) {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          },
        });
        if (signUpError) {
          setError(plainAuthError(signUpError.message));
          return;
        }
        if (data.session) {
          router.replace(firstPage());
          router.refresh();
          return;
        }
        setNotice("Check your email to confirm your account.");
        return;
      }

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (signInError) {
        setError(plainAuthError(signInError.message));
        return;
      }
      router.replace(firstPage());
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="site s-login">
      <div className="s-login-glow lg:hidden" aria-hidden="true" />
      <section className="s-panel s-login-side max-lg:hidden">
        <div className="s-login-light" aria-hidden="true" />
        <div className="left-[52px] top-[44px] flex">
          <LogoText className="leading-none" />
        </div>
        <h2>
          Run your business
          <br />
          by asking.
        </h2>
        <div className="s-login-chat" aria-hidden="true">
          <div className="s-bubble s-bubble-line">Which products should I reorder?</div>
          <p>Reorder these three first. They will run out soonest.</p>
          <ReorderPreview />
        </div>
        <div className="s-float" aria-hidden="true">
          <ApprovalPreview />
        </div>
      </section>

      <section className="s-login-main">
        <div className="s-login-logo lg:hidden">
          <LogoText className="leading-none" />
        </div>
        <form onSubmit={handleSubmit} className="s-login-form" noValidate>
          <h1>{createMode ? "Create your account" : "Welcome back"}</h1>
          <p className="s-mu">
            {createMode ? "Your first question is a minute away." : "Log in to continue to dYna."}
          </p>

          <button
            type="button"
            onClick={() => handleOAuth("google")}
            disabled={busy || !CONFIGURED}
            className="s-btn s-out"
          >
            <GoogleMark size={19} />
            Continue with Google
          </button>
          <button
            type="button"
            onClick={() => handleOAuth("github")}
            disabled={busy || !CONFIGURED}
            className="s-btn s-out mt-[10px]"
          >
            <GitHubMark size={19} />
            Continue with GitHub
          </button>

          <div className="s-or s-mu">
            <i aria-hidden="true" />
            or use email
            <i aria-hidden="true" />
          </div>

          <label htmlFor="auth-email">Email</label>
          <input
            id="auth-email"
            type="email"
            name="email"
            autoComplete="email"
            placeholder="name@company.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="s-field"
          />
          <label htmlFor="auth-password" className="mt-4">
            Password
          </label>
          <input
            id="auth-password"
            type="password"
            name="password"
            autoComplete={createMode ? "new-password" : "current-password"}
            placeholder={createMode ? "At least 6 characters" : "Your password"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="s-field"
          />

          <button type="submit" disabled={busy || !CONFIGURED} className="s-btn mt-[22px]">
            {submitting
              ? createMode
                ? "Creating account..."
                : "Signing in..."
              : createMode
                ? "Create account"
                : "Log in"}
          </button>

          {error && (
            <p role="alert" className="mt-3 text-[14px] text-bad">
              {error}
            </p>
          )}

          {notice && (
            <p role="status" className="mt-3 text-[14px] text-ok">
              {notice}
            </p>
          )}

          <p className="s-mu mt-[22px] text-center text-[15px]">
            {createMode ? "Already have an account? " : "New here? "}
            <button type="button" onClick={switchMode} className="s-link">
              {createMode ? "Log in" : "Create an account"}
            </button>
          </p>

          {!CONFIGURED && (
            <p className="s-mu mt-3 text-center text-[14px]">
              Authentication is not configured yet.
            </p>
          )}
        </form>
        <div className="s-login-theme">
          <ThemeSwitch />
        </div>
      </section>
    </div>
  );
}
