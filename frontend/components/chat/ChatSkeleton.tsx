"use client";

import Skeleton, { DelayedSkeleton } from "@/components/ui/Skeleton";
import { useIsPhone } from "@/lib/useIsPhone";
import { CARD_BOX } from "./CardHead";

const STATS = [
  { label: 67, value: 45, phoneValue: 30 },
  { label: 60, value: 130, phoneValue: 97 },
  { label: 69, value: 14, phoneValue: 11 },
];
const ROWS = [
  { name: 60, count: 17 },
  { name: 71, count: 15 },
  { name: 87, count: 17 },
];

/** A chat while it loads, in the exact layout of the chat page. */
export default function ChatSkeleton() {
  const phone = useIsPhone();
  const pad = phone ? "px-3.5" : "px-[18px]";
  return (
    <DelayedSkeleton>
      <div className="flex flex-col gap-3 max-lg:gap-[15px]">
        <div className="mb-2 self-end rounded-[16px] bg-bubble px-[18px] py-3 max-lg:mb-0 max-lg:rounded-[22px] max-lg:px-4 max-lg:py-[11px]">
          <Skeleton className="h-[18px] w-[180px]" />
        </div>
        <div className="flex h-[26px] items-center max-lg:pl-[25px]">
          <Skeleton className="h-[13px] w-[176px]" />
        </div>
        <div className="flex flex-col gap-1.5 py-[3px]">
          <Skeleton className="h-[18px] w-[430px] max-w-[94%]" />
          {phone && <Skeleton className="h-[18px] w-[122px]" />}
        </div>
        <div className="flex h-[26px] items-center">
          <Skeleton className="h-[13px] w-[82px] max-lg:w-[231px]" />
        </div>
        <div className={CARD_BOX}>
          <div className={`flex items-center gap-3 py-3.5 max-lg:py-3 ${pad}`}>
            <Skeleton className="size-[34px] !rounded-[9px]" />
            <div className="flex flex-col gap-[3px]">
              <Skeleton className="h-[17px] w-[101px]" />
              <Skeleton className="h-[15px] w-[51px]" />
            </div>
          </div>
          <div className="flex border-t border-card-line">
            {STATS.map((stat, index) => (
              <div
                key={stat.label}
                className={`h-[82px] flex-1 pt-4 max-lg:h-[66px] max-lg:pt-[11px] ${pad} ${index ? "border-l border-card-line" : ""}`}
              >
                <Skeleton className="h-[14px]" style={{ width: stat.label }} />
                <Skeleton
                  className="mt-1.5 h-[28px] max-w-full max-lg:mt-1 max-lg:h-5"
                  style={{ width: phone ? stat.phoneValue : stat.value }}
                />
              </div>
            ))}
          </div>
          {!phone && (
            <div className={`flex h-[43px] items-center justify-between border-t border-card-line ${pad}`}>
              <Skeleton className="h-[14px] w-[89px]" />
              <Skeleton className="h-[14px] w-[38px]" />
            </div>
          )}
          <div className={`flex h-[33px] items-center border-t border-card-line bg-card-strip ${pad}`}>
            <Skeleton className="h-[14px] w-[44px]" />
            <span className="flex-1" />
            {!phone && <Skeleton className="mr-[123px] h-[14px] w-[118px]" />}
            <Skeleton className="h-[14px] w-[38px]" />
            <Skeleton className="ml-[90px] h-[14px] w-[30px] max-lg:ml-16" />
          </div>
          {ROWS.map((row) => (
            <div key={row.name} className={`border-t border-row-line ${pad}`}>
              <div className="flex h-[42px] items-center max-lg:h-[37px]">
                <Skeleton className="h-4" style={{ width: row.name }} />
                <span className="flex-1" />
                {!phone && <Skeleton className="mr-[112px] h-[5px] w-[150px] !rounded-[3px]" />}
                <Skeleton className="h-4" style={{ width: row.count }} />
                <Skeleton className="ml-[53px] h-4 w-[67px] max-lg:ml-[26px]" />
              </div>
              {phone && <Skeleton className="mb-[9px] h-1 w-full !rounded-[2px]" />}
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-[7px] pt-[3px]">
          <Skeleton className="h-[18px] w-[99%]" />
          <Skeleton className="h-[18px] w-[35%]" />
        </div>
        {!phone && <Skeleton className="ml-[29px] mt-1 h-[15px] w-[22px]" />}
      </div>
    </DelayedSkeleton>
  );
}
