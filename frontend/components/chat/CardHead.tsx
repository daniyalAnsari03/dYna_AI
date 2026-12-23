import type { ReactNode } from "react";
import Icon, { type IconName } from "@/components/ui/icons";

/** The box of every card in a chat (data and approvals). */
export const CARD_BOX =
  "min-w-0 overflow-hidden rounded-[14px] border border-card-line bg-card max-lg:rounded-[22px] max-lg:border-0";

/** Top of a chat card: icon, name and where it comes from. */
export default function CardHead({
  icon,
  title,
  subtitle,
  children,
}: {
  icon: IconName;
  title: string;
  subtitle: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 border-b border-card-line px-[18px] py-3.5 max-lg:px-[15px] max-lg:py-3">
      <span className="grid size-[34px] shrink-0 place-items-center rounded-[9px] bg-card-icon-bg text-card-icon">
        <Icon name={icon} size={17} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14px] font-semibold">{title}</p>
        <p className="mt-[3px] truncate text-[12px] text-text-secondary">{subtitle}</p>
      </div>
      {children}
    </div>
  );
}
