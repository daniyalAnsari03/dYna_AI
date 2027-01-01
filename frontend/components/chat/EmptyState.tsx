import { DynaMark } from "@/components/dyna-brand";
import Greeting from "./Greeting";

/** Logo and greeting of the empty chat. */
export default function EmptyState() {
  return (
    <div className="flex flex-col items-center">
      {/* the breathing Y; the margins keep the text and the input in their place */}
      <div className="-my-[9px]">
        <DynaMark size={130} intro />
      </div>
      <Greeting className="mt-6 flex min-h-[66px] items-center text-[38px]" />
    </div>
  );
}
