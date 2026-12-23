"use client";

import { useState, type ReactNode } from "react";
import BrandLogo from "@/components/ui/BrandLogo";
import Icon from "@/components/ui/icons";
import PopMenu, { type PopMenuItem } from "@/components/ui/PopMenu";
import { PROVIDER_OPTIONS, type ProviderKey } from "@/lib/connectorsApi";

/** "Add": a database (then which one) or an own MCP server. */
export default function AddConnectorMenu({
  label,
  triggerClassName,
  onDatabase,
  onMcp,
  children,
}: {
  label?: string;
  triggerClassName: string;
  onDatabase: (provider: ProviderKey) => void;
  onMcp: () => void;
  children: ReactNode;
}) {
  const [databases, setDatabases] = useState(false);
  const items: PopMenuItem[] = databases
    ? PROVIDER_OPTIONS.map((option) => ({
        label: option.label,
        icon: <BrandLogo provider={option.key} size={18} />,
        onSelect: () => onDatabase(option.key),
      }))
    : [
        {
          label: "Connect a database",
          icon: <Icon name="database" size={17} />,
          keepOpen: true,
          onSelect: () => setDatabases(true),
        },
        { label: "Add custom MCP", icon: <Icon name="node" size={17} />, onSelect: onMcp },
      ];
  return (
    <PopMenu
      label={label}
      triggerClassName={triggerClassName}
      width={230}
      heading={databases ? "Add a database" : undefined}
      items={items}
      onOpen={() => setDatabases(false)}
    >
      {children}
    </PopMenu>
  );
}
