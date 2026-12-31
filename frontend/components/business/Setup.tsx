"use client";

import { t } from "@/lib/businessWords";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { MobileBar } from "@/components/shell/MobilePage";
import Icon from "@/components/ui/icons";
import Switch from "@/components/ui/Switch";
import { businessNav, firstSections, kindName, toggleSection, type Kind, type Section, type ShopForm } from "@/lib/business";
import { businessErrorCode, businessErrorMessage, createBusiness, updateBusiness } from "@/lib/businessApi";
import { loadBusiness, setBusiness, useBusiness } from "@/lib/businessStore";
import { useIsPhone } from "@/lib/useIsPhone";
import { Avatar, BOX, BusinessLogo, ErrorLine, GHOST_BTN, MAIN_BTN, TITLE } from "./parts";
import { AboutFields, cleanForm, SectionSwitches } from "./SetupFields";
import TeamStep from "./TeamStep";

const STEPS = [
  { get name() { return t("Your business"); }, get hint() { return t("Name and type"); } },
  { get name() { return t("What you need"); }, get hint() { return t("What you use"); } },
  { get name() { return t("Your team"); }, get hint() { return t("Invite people"); } },
] as const;

const PICKED: Record<Kind, string> = {
  get retail() { return t("Picked for retail."); },
  get wholesale() { return t("Picked for wholesale."); },
  get both() { return t("Picked for retail and wholesale."); },
};

/** Two questions that say more than the name of a section. */
const ASKED: readonly { key: Section; title: string; sub: string }[] = [
  { key: "variants", get title() { return t("Do your products have sizes or colours?"); }, get sub() { return t("Like clothes, shoes, or cloth by gaz and metre"); } },
  { key: "watch", get title() { return t("Do other people sell in your shop?"); }, get sub() { return t("You see when they sell below the normal price, and you can set how much discount each person may give"); } },
];

/** The three setup steps. The business is made at the end of the second one. */
export default function Setup() {
  const router = useRouter();
  const phone = useIsPhone();
  const state = useBusiness();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [form, setForm] = useState<ShopForm>({
    name: "",
    kind: "both",
    city: "",
    currency: "PKR",
    sections: firstSections("both"),
  });
  const [touched, setTouched] = useState(false);
  const [made, setMade] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const exists = state.status === "ready";

  // the setup is for a person without a business
  useEffect(() => {
    if (exists && !made && !busy) router.replace("/business");
  }, [exists, made, busy, router]);

  const go = (next: 1 | 2 | 3) => {
    setError(null);
    setStep(next);
    bodyRef.current?.scrollTo({ top: 0 });
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const clean = cleanForm(form);
      const business = made ? await updateBusiness(clean) : await createBusiness(clean);
      setMade(true);
      setBusiness(business);
      go(3);
    } catch (reason) {
      setError(businessErrorMessage(reason));
      if (businessErrorCode(reason) === "has_business") void loadBusiness();
    } finally {
      setBusy(false);
    }
  };

  const next = () => {
    if (step === 1) {
      if (form.name.trim() === "") {
        setError(t("Write the name of your business."));
        return;
      }
      go(2);
    } else if (step === 2) {
      void save();
    } else {
      router.push("/business");
    }
  };
  const back = () => (step === 1 ? router.push("/business") : go(step === 2 ? 1 : 2));
  // the back button of a phone goes one step back first (components/shell/PhoneBack.tsx)
  useEffect(() => {
    if (!phone || (step === 1 && !busy)) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      if (!busy) back();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const title = [t("Tell us about your business"), t("Choose what you need"), t("Invite your team")][step - 1];
  const sub = [
    phone ? t("You can change this later.") : t("You can change all of this later."),
    phone ? PICKED[form.kind] : t`${PICKED[form.kind]} You can turn any of them on or off.`,
    phone ? t("You can skip this.") : t("Each person sees only what their job needs. You can skip this."),
  ][step - 1];
  const nextLabel = busy ? t("Saving…") : step === 3 ? t("Open my shop") : t("Continue");

  const choose = (sections: Section[]) => {
    setTouched(true);
    setForm((now) => ({ ...now, sections }));
  };

  const body = (
    <>
      {step === 1 && (
        <AboutFields
          form={form}
          onChange={(part) => {
            setError(null);
            setForm((now) => ({ ...now, ...part }));
          }}
          onKind={(kind) =>
            setForm((now) => ({ ...now, kind, sections: touched ? now.sections : firstSections(kind) }))
          }
        />
      )}
      {step === 2 && (
        <>
          <div className={`${BOX} shrink-0`}>
            {ASKED.map(({ key, title: question, sub: example }) => (
              <button
                key={key}
                type="button"
                role="switch"
                aria-checked={form.sections.includes(key)}
                onClick={() => choose(toggleSection(form.sections, key))}
                className="flex w-full items-center gap-3 border-t border-row-line px-3.5 py-2.5 text-left outline-none first:border-t-0 hover:bg-card-strip focus-visible:bg-card-strip max-lg:px-4 max-lg:py-[13px]"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{question}</span>
                  <span className="mt-0.5 block text-[12.5px] leading-[1.4] text-text-secondary max-lg:text-[13.5px]">{example}</span>
                </span>
                <Switch on={form.sections.includes(key)} size="md" />
              </button>
            ))}
          </div>
          <SectionSwitches sections={form.sections} without={ASKED.map((item) => item.key)} onChange={choose} />
        </>
      )}
      {step === 3 && state.status === "ready" && <TeamStep me={state.business.me} />}
      <ErrorLine>{error}</ErrorLine>
    </>
  );

  if (phone) {
    return (
      <div className="m-panel m-page absolute inset-0 overflow-hidden text-[16px]">
        <MobileBar>
          <span className="flex-1 text-center font-semibold">{t("Set up")}</span>
        </MobileBar>
        <div className="m-sheet flex flex-col">
          <div
            ref={bodyRef}
            className="chat-scrollbar flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto overscroll-contain px-[18px] pb-6 pt-[22px]"
          >
            <div role="img" className="flex shrink-0 gap-1.5" aria-label={t`Step ${step} of 3`}>
              {STEPS.map(({ name }, index) => (
                <span key={name} className={`h-1 flex-1 rounded ${index < step ? "bg-btn" : "bg-card-line"}`} />
              ))}
            </div>
            <div className="shrink-0">
              <h1 className={TITLE}>{title}</h1>
              <p className="mt-1 text-text-secondary">{sub}</p>
            </div>
            {body}
          </div>
          <div className="shrink-0 border-t border-m-line px-[18px] pb-[max(24px,env(safe-area-inset-bottom))] pt-[22px]">
            <button type="button" disabled={busy} onClick={next} className={`${MAIN_BTN} w-full`}>
              {nextLabel}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col text-[14px]">
      <header className="flex shrink-0 items-center justify-between px-7 py-[18px]">
        <BusinessLogo size={22} />
        <Link
          href="/business"
          className="ui-focus flex items-center gap-2.5 rounded text-text-secondary transition-colors hover:text-text"
        >
          <Icon name="close" size={18} strokeWidth={1.5} />{" "}{t("Exit setup")}
        </Link>
      </header>
      <div className="grid min-h-0 flex-1 grid-cols-[240px_minmax(0,1fr)_300px] border-t border-side-line max-xl:grid-cols-[220px_minmax(0,1fr)]">
        <ol className="flex flex-col gap-1.5 border-r border-side-line px-6 py-7">
          {STEPS.map(({ name, hint }, index) => {
            const number = index + 1;
            const done = number < step;
            const on = number === step;
            return (
              <li key={name} aria-current={on ? "step" : undefined} className="flex items-start gap-3 py-2.5">
                <span
                  className={`grid size-[26px] shrink-0 place-items-center rounded-full border text-[12px] font-semibold ${
                    on
                      ? "border-btn bg-btn text-btn-text"
                      : done
                        ? "border-card-icon-bg bg-card-icon-bg"
                        : "border-input-line text-text-secondary"
                  }`}
                >
                  {done ? <Icon name="check" size={13} strokeWidth={2.2} /> : number}
                </span>
                <span>
                  <span className={`block font-medium ${on ? "" : "text-text-secondary"}`}>{name}</span>
                  <span className="mt-0.5 block text-[12.5px] text-text-secondary">{hint}</span>
                </span>
              </li>
            );
          })}
        </ol>
        <div className="flex min-h-0 flex-col px-11 pt-[30px]">
          <div ref={bodyRef} className="chat-scrollbar -mx-2 min-h-0 flex-1 overflow-y-auto px-2 pb-4">
            <h1 className={TITLE}>{title}</h1>
            <p className="mb-5 mt-1 text-text-secondary">{sub}</p>
            <div className="flex flex-col gap-[18px]">{body}</div>
          </div>
          <div className="flex shrink-0 justify-between border-t border-side-line pb-6 pt-4">
            <button type="button" disabled={busy} onClick={back} className={GHOST_BTN}>
              {step === 1 ? t("Cancel") : t("Back")}
            </button>
            <button type="button" disabled={busy} onClick={next} className={MAIN_BTN}>
              {nextLabel}
            </button>
          </div>
        </div>
        <aside
          aria-label={t("Your shop")}
          className="chat-scrollbar flex flex-col gap-[3px] overflow-y-auto border-l border-side-line px-5 py-7 max-xl:hidden"
          style={{ background: "var(--side)" }}
        >
          <p className="mb-2.5 text-[12.5px] text-text-secondary">{t("Your shop")}</p>
          <div className="px-2 pb-2.5">
            <BusinessLogo size={20} />
          </div>
          <div className="mb-2 flex items-center gap-2.5 rounded-[14px] border border-card-line bg-card px-2.5 py-2">
            <Avatar name={form.name.trim() || "Your business"} />
            <span className="min-w-0">
              <span className="block truncate font-medium">{form.name.trim() || t("Your business")}</span>
              <span className="mt-0.5 block text-[12.5px] text-text-secondary">{kindName(form.kind)}</span>
            </span>
          </div>
          {businessNav("owner", form.sections).map((item) => (
            <span key={item.href} className="flex h-9 shrink-0 items-center gap-3 px-2.5">
              <Icon name={item.icon} size={17} strokeWidth={1.5} />
              {item.label}
            </span>
          ))}
        </aside>
      </div>
    </div>
  );
}
