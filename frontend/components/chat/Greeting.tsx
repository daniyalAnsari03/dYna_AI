"use client";

import { useAccount } from "@/components/auth/UserRow";
import DynaWords from "@/components/ui/DynaWords";
import { nameToSay, useChatLine, withName } from "@/lib/greeting";

/** The line over an empty dYna chat; it changes by itself with the time of the day. */
export default function Greeting({ className = "" }: { className?: string }) {
  const line = useChatLine();
  const { user, name } = useAccount();
  // the place is kept until the clock, and the name where it is said, are known
  const known = line !== null && (user !== null || !line.includes("{}"));
  return (
    <h1 className={`text-balance text-center font-serif-thin leading-[1.1] text-text ${className}`}>
      {known ? (
        <span key={line} className="ui-fade-in inline-block">
          <DynaWords>{withName(line, nameToSay(name))}</DynaWords>
        </span>
      ) : (
        " "
      )}
    </h1>
  );
}
