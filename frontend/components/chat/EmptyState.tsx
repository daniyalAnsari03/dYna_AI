import { DynaMark } from "@/components/dyna-brand";
import { LogoText } from "@/components/ui/Logo";

/** Logo and name of the empty chat. */
export default function EmptyState() {
  return (
    <div className="flex flex-col items-center">
      {/* the breathing Y; the margins keep the text and the input in their place */}
      <div className="-my-[9px]">
        <DynaMark size={130} intro />
      </div>
      <LogoText size={66} ai={34} className="mt-6 block leading-none" />
    </div>
  );
}
