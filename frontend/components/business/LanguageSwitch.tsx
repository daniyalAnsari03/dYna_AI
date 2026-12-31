"use client";

import TwoWaySwitch from "@/components/ui/TwoWaySwitch";
import { chooseLanguage, t, useLanguage, type Language } from "@/lib/businessWords";

// each language is written in itself, in both languages
const LANGUAGES: readonly { value: Language; label: string }[] = [
  { value: "en", label: "English" },
  { value: "ur", label: "Roman Urdu" },
];

/** English | Roman Urdu, for all of dYna Business. */
export default function LanguageSwitch({ phone = false }: { phone?: boolean }) {
  return <TwoWaySwitch label={t("Language")} options={LANGUAGES} value={useLanguage()} phone={phone} onPick={(value) => void chooseLanguage(value)} />;
}
