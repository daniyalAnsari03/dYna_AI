"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { LogoShape } from "@/components/business/parts";
import { EASE_OUT } from "@/components/ui/Modal";
import { getBusiness } from "@/lib/businessApi";
import { tellAppTheme } from "@/lib/nativeApp";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { readStoredTheme } from "@/lib/theme";

/** the opening is seen to its end, also when the answer is there sooner */
const OPENING_MS = 1500;
/** a slow answer does not hold the app */
const LONGEST_MS = 6000;
const LETTERS = [
  { text: "d" },
  { text: "Y", look: "font-serif font-normal text-logo" },
  { text: "n" },
  { text: "a" },
  { text: "AI", look: "ml-3 font-serif text-[27px] font-normal tracking-normal text-text-secondary" },
];

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Business for the people of a shop, the dYna chat for everybody else, the login for a guest. */
async function firstOf(): Promise<string> {
  const supabase = getSupabaseBrowserClient();
  const session = supabase === null ? null : (await supabase.auth.getSession()).data.session;
  if (session === null) return "/login";
  try {
    const answer = await Promise.race([getBusiness(), wait(LONGEST_MS)]);
    return answer && answer.shop !== null ? "/business" : "/new";
  } catch {
    return "/new";
  }
}

/** The opening of the Android app: the Y, then the name letter by letter, then the app. */
export default function AppStart() {
  const router = useRouter();
  const still = useReducedMotion();

  useEffect(() => {
    let here = true;
    tellAppTheme(readStoredTheme());
    void Promise.all([firstOf().catch(() => "/login"), wait(OPENING_MS)]).then(([page]) => {
      if (here) router.replace(page);
    });
    return () => {
      here = false;
    };
  }, [router]);

  return (
    <main className="ui app-open flex h-dvh flex-col items-center justify-center text-text">
      <h1 className="sr-only">dYna AI</h1>
      <svg width="150" height="150" viewBox="-68 -68 136 136" aria-hidden="true">
        <LogoShape />
      </svg>
      <p aria-hidden="true" className="mt-4 whitespace-nowrap text-[47px] font-medium leading-none tracking-[-0.5px]">
        {LETTERS.map(({ text, look = "" }, index) => (
          <motion.span
            key={text}
            className={`inline-block ${look}`}
            initial={still ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.32, delay: 0.25 + index * 0.13, ease: EASE_OUT }}
          >
            {text}
          </motion.span>
        ))}
      </p>
    </main>
  );
}
