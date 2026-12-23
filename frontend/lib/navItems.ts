/** Hides the Marketplace entry unless the backend switch is known to be on. */
export function visibleNavItems<T extends { href: string }>(
  items: readonly T[],
  marketplaceEnabled: boolean | null,
): T[] {
  return items.filter((item) => item.href !== "/marketplace" || marketplaceEnabled === true);
}
