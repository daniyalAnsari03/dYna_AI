"use client";

import PageShell from "@/components/chat/PageShell";
import { useMarketplaceEnabled } from "@/lib/marketplaceStatus";
import MarketplacePage from "./MarketplacePage";

/** Shows the marketplace only when the backend switch MARKETPLACE_ENABLED is on. */
export default function MarketplaceGate() {
  const enabled = useMarketplaceEnabled();
  if (enabled === true) return <MarketplacePage />;
  return (
    <PageShell>
      <div className="min-w-0">
        <h1 className="text-[28px] font-semibold leading-tight text-text-heading md:text-4xl">
          AI Marketplace
        </h1>
        {enabled === false && (
          <p role="status" className="mt-2 text-[15px] leading-relaxed text-text-secondary">
            Marketplace is paused. Marketplace agents are not used in tasks right now.
          </p>
        )}
      </div>
    </PageShell>
  );
}
