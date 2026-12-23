export const MAX_MEMORY_CHARS = 500;

export const EMPTY_REASON = "Memory text is required.";
export const TOO_LONG_REASON = "Memory text must be 500 characters or fewer.";
export const SENSITIVE_REASON =
  "Do not save passwords, keys, tokens, card numbers or ID numbers as memories.";

export type SensitiveCheck = { ok: true } | { ok: false; reason: string };

const CREDENTIAL_PHRASE =
  /\b(?:password|passwd|passphrase|pwd|api[\s_-]?key|secret|access[\s_-]?token|auth[\s_-]?token|private[\s_-]?key)\b/i;

const TOKEN_PATTERNS: RegExp[] = [
  /\b(?:sk|rk|pk)-[A-Za-z0-9_-]{8,}\b/i,
  /\bgh[pousr]_[A-Za-z0-9]{8,}\b/i,
  /\bxox[baprs]-[A-Za-z0-9-]{8,}\b/i,
  /\bAIza[A-Za-z0-9_-]{16,}\b/,
  /\bya29\.[A-Za-z0-9_-]{16,}\b/,
];

const GOVERNMENT_ID_PATTERNS: RegExp[] = [
  /\b\d{3}-\d{2}-\d{4}\b/,
  /\b\d{5}-\d{7}-\d\b/,
  /\b(?:cnic|ssn|passport|national[\s_-]?id|government[\s_-]?id|id)\s*(?:no\.?|number)?\s*[:#]?\s*[A-Z0-9][A-Z0-9-]{5,}\b/i,
];

function passesLuhn(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let value = digits.charCodeAt(index) - 48;
    if (double) {
      value *= 2;
      if (value > 9) value -= 9;
    }
    sum += value;
    double = !double;
  }
  return sum % 10 === 0;
}

function containsCardNumber(text: string): boolean {
  const candidates = text.match(/\d(?:[\d -]{11,23})\d/g) ?? [];
  return candidates.some((candidate) => {
    const digits = candidate.replace(/[ -]/g, "");
    return (
      digits.length >= 13 && digits.length <= 19 && passesLuhn(digits)
    );
  });
}

function containsLongRandomString(text: string): boolean {
  const candidates = text.match(/[A-Za-z0-9_+/=-]{20,}/g) ?? [];
  return candidates.some((candidate) => {
    const token = candidate.replace(/^[=+/=-]+|[=+/=-]+$/g, "");
    if (token.length < 20) return false;
    return (
      /[A-Za-z]/.test(token) &&
      /[0-9]/.test(token) &&
      !/^(.)\1+$/.test(token)
    );
  });
}

/** Rejects empty, oversized and credential-like memory text. */
export function checkSensitiveText(raw: string): SensitiveCheck {
  const text = raw.trim();
  if (text.length === 0) return { ok: false, reason: EMPTY_REASON };
  if (text.length > MAX_MEMORY_CHARS) {
    return { ok: false, reason: TOO_LONG_REASON };
  }
  if (
    CREDENTIAL_PHRASE.test(text) ||
    TOKEN_PATTERNS.some((pattern) => pattern.test(text)) ||
    containsLongRandomString(text) ||
    GOVERNMENT_ID_PATTERNS.some((pattern) => pattern.test(text)) ||
    containsCardNumber(text)
  ) {
    return { ok: false, reason: SENSITIVE_REASON };
  }
  return { ok: true };
}
