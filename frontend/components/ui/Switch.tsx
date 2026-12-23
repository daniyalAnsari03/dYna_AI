/** The visual switch of the design; the parent row carries role="switch". */
export default function Switch({ on, size = "sm" }: { on: boolean; size?: "sm" | "md" }) {
  // sm: "+" menu (36x21), md: settings rows (38x22)
  const box = size === "sm" ? "h-[21px] w-9" : "h-[22px] w-[38px]";
  const knob = size === "sm" ? "size-[15px]" : "size-4";
  const shift = size === "sm" ? "translate-x-[15px]" : "translate-x-4";
  return (
    <span
      aria-hidden="true"
      className={`relative block shrink-0 rounded-xl transition-colors duration-150 ease-out motion-reduce:transition-none ${box} ${
        on ? "bg-switch-on" : size === "sm" ? "bg-switch-off" : "bg-switch-off-md"
      }`}
    >
      <span
        className={`absolute left-[3px] top-[3px] block rounded-full transition-transform duration-150 ease-out motion-reduce:transition-none ${knob} ${
          on
            ? `bg-switch-on-knob ${shift}`
            : size === "sm"
              ? "bg-switch-off-knob"
              : "bg-switch-off-knob-md"
        }`}
      />
    </span>
  );
}
