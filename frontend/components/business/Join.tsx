"use client";

import { t } from "@/lib/businessWords";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAccount } from "@/components/auth/UserRow";
import { ROLE_LABEL, ROLE_TEXT } from "@/lib/business";
import { businessErrorCode, businessErrorMessage, joinBusiness, previewJoin, type JoinPreview } from "@/lib/businessApi";
import { setBusiness } from "@/lib/businessStore";
import { BOX, BusinessMark, ErrorLine, IconBox, MAIN_BTN, Row } from "./parts";

type View = { status: "loading" } | { status: "bad"; message: string; retry: boolean } | { status: "open"; preview: JoinPreview };

/** The page behind an invite link: the business, the role, and Join. */
export default function Join() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const { email, logout } = useAccount();
  const [view, setView] = useState<View>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    previewJoin(token).then(
      (preview) => {
        if (active) setView({ status: "open", preview });
      },
      (reason: unknown) => {
        if (!active) return;
        const code = businessErrorCode(reason);
        setView({ status: "bad", message: businessErrorMessage(reason), retry: code !== "link_invalid" });
      },
    );
    return () => {
      active = false;
    };
  }, [token, attempt]);

  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      setBusiness(await joinBusiness(token));
      router.replace("/business");
    } catch (reason) {
      setBusy(false);
      if (businessErrorCode(reason) === "link_invalid") {
        setView({ status: "bad", message: businessErrorMessage(reason), retry: false });
      } else setError(businessErrorMessage(reason));
    }
  };

  const open = view.status === "open" ? view.preview : null;
  return (
    <div className="ui chat-page m-page relative flex h-dvh w-full overflow-hidden text-[15px] text-text lg:items-center lg:justify-center lg:[background:var(--page)]!">
      <main
        aria-busy={view.status === "loading"}
        className="m-sheet flex flex-col lg:!relative lg:!inset-auto lg:max-h-[92dvh] lg:w-[430px] lg:!rounded-[28px] lg:border lg:!border-card-line lg:[background:var(--modal)]!"
      >
        <div className="chat-scrollbar flex min-h-0 flex-1 flex-col items-center gap-3.5 overflow-y-auto px-[18px] pb-6 pt-[70px] text-center lg:px-8 lg:pt-10">
          <span className="grid size-[76px] shrink-0 place-items-center rounded-[22px] border border-card-line bg-card">
            <BusinessMark size={50} />
          </span>
          {view.status === "loading" && <p role="status" className="text-text-secondary">{t("Opening the invite…")}</p>}
          {view.status === "bad" && (
            <>
              <h1 className="font-serif text-[29px] leading-[1.25]">{view.retry ? t("Could not open the invite") : t("This link does not work")}</h1>
              <p role="alert" className="leading-[1.6] text-text-secondary">
                {view.retry
                  ? view.message
                  : t("This link is old or already used. Ask the shop owner for a new link.")}
              </p>
            </>
          )}
          {open !== null && (
            <>
              <h1 className="font-serif text-[29px] leading-[1.25] [overflow-wrap:anywhere]">
                {open.state === "already_member" ? t`You are already in ${open.shop_name}` : t`Join ${open.shop_name}`}
              </h1>
              <p className="leading-[1.6] text-text-secondary">
                {open.state === "ready" && t("You are invited to work in dYna Business.")}
                {open.state === "already_member" && t("Send this link to the person it is for. It still works.")}
                {open.state === "has_business" &&
                  t("This account already has a shop. Use another account to join.")}
              </p>
              {open.state !== "already_member" && (
                <div className={`${BOX} mt-2 w-full shrink-0 text-left`}>
                  <Row left={<IconBox name="sale" />} title={t("Your job")} sub={ROLE_LABEL[open.role]} />
                  <Row left={<IconBox name="box" />} title={t("You can see")} sub={ROLE_TEXT[open.role].see} />
                  <Row left={<IconBox name="shieldPlain" />} title={t("Your chats")} sub={t("Only you can see")} />
                </div>
              )}
              <ErrorLine>{error}</ErrorLine>
            </>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-center gap-2.5 px-[18px] pb-[max(24px,env(safe-area-inset-bottom))] text-center lg:px-8 lg:pb-8">
          {email !== "" && (
            <p className="max-w-full text-[12.5px] leading-[1.5] text-text-secondary [overflow-wrap:anywhere]">
              {t("Logged in as")}{" "}{email}.{" "}
              <button
                type="button"
                disabled={busy}
                onClick={() => void logout(`/join/${token}`)}
                className="ui-focus rounded text-text underline underline-offset-2"
              >
                {t("Use another account")}
              </button>
            </p>
          )}
          {open?.state === "ready" && (
            <button type="button" disabled={busy} onClick={() => void join()} className={`${MAIN_BTN} w-full`}>
              {busy ? t("Joining…") : t("Join")}
            </button>
          )}
          {(open?.state === "already_member" || open?.state === "has_business") && (
            <Link href="/business" className={`${MAIN_BTN} w-full`}>
              {t("Open my shop")}
            </Link>
          )}
          {view.status === "bad" &&
            (view.retry ? (
              <button
                type="button"
                className={`${MAIN_BTN} w-full`}
                onClick={() => {
                  setView({ status: "loading" });
                  setAttempt((now) => now + 1);
                }}
              >
                {t("Try again")}
              </button>
            ) : (
              <Link href="/new" className={`${MAIN_BTN} w-full`}>
                {t("Go to dYna")}
              </Link>
            ))}
        </div>
      </main>
    </div>
  );
}
