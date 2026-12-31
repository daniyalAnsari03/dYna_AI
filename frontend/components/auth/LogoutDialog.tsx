"use client";

import { useState } from "react";
import { Handle } from "@/components/chat/StepsSheet";
import Modal from "@/components/ui/Modal";
import { tInBusiness as t } from "@/lib/businessWords";
import { useIsPhone } from "@/lib/useIsPhone";

/** Asks once more before somebody is logged out: a popup on a computer, a sheet from below on a phone. */
export default function LogoutDialog({
  open,
  onClose,
  logout,
}: {
  open: boolean;
  onClose: () => void;
  logout: () => Promise<void>;
}) {
  const phone = useIsPhone();
  const [busy, setBusy] = useState(false);
  const leave = async () => {
    setBusy(true);
    try {
      await logout();
    } finally {
      setBusy(false);
      onClose();
    }
  };

  const big = phone ? "!h-12 w-full !rounded-[24px] !text-[16px]" : "";
  const cancel = (
    <button key="cancel" type="button" data-autofocus disabled={busy} onClick={onClose} className={`ui-ghost ${big}`}>
      {t("Cancel")}
    </button>
  );
  const confirm = (
    <button
      key="confirm"
      type="button"
      disabled={busy}
      onClick={() => void leave()}
      className={`ui-btn !bg-danger-button !text-white hover:!bg-danger-button-hover ${big}`}
    >
      {t("Log out")}
    </button>
  );
  return (
    <Modal
      open={open}
      onClose={onClose}
      closeDisabled={busy}
      labelledBy="logout-title"
      initialFocus="[data-autofocus]"
      mobile={phone ? "sheet" : "popup"}
      className={phone ? "" : "w-full max-w-[380px] rounded-[18px] p-[26px]"}
    >
      {phone && <Handle />}
      <div className={phone ? "px-6 pb-[max(26px,env(safe-area-inset-bottom))] pt-3" : ""}>
        <h2 id="logout-title" className={`font-semibold ${phone ? "text-[20px]" : "text-[18px]"}`}>
          {t("Log out?")}
        </h2>
        <p className={`leading-relaxed text-text-secondary ${phone ? "mt-2 text-[15px]" : "mt-3 text-[14px]"}`}>
          {t("You will have to log in again to use dYna.")}
        </p>
        <div className={phone ? "mt-6 flex flex-col gap-2.5" : "mt-[22px] flex justify-end gap-2"}>
          {phone ? [confirm, cancel] : [cancel, confirm]}
        </div>
      </div>
    </Modal>
  );
}
