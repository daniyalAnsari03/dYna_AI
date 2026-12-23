/**
 * The page a signed-out person asked for, kept over the login. It is a cookie
 * and not a part of the address, so the secret of an invite link never reaches
 * the login service or Google.
 */
export const RETURN_COOKIE = "dyna-return";
export const RETURN_SECONDS = 3600;

const ALLOWED = /^\/(?:business|join)(?:\/[A-Za-z0-9_-]{1,100}){0,2}$/;

/** The path when it is one of our own that may be kept, else null. */
export function returnPath(value: string | null | undefined): string | null {
  return value != null && ALLOWED.test(value) ? value : null;
}
