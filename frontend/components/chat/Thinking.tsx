import { DynaMark } from "@/components/dyna-brand";

/** The owner's Y logo, breathing while dYna thinks or works. */
export function ThinkingMark() {
  return (
    <span aria-hidden="true" className="flex size-5 shrink-0 items-center justify-center">
      <DynaMark size={20} />
    </span>
  );
}
