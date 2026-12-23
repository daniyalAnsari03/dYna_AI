import BrandLogo from "@/components/ui/BrandLogo";
import Icon from "@/components/ui/icons";
import { isMcp, type AnyConnection } from "@/lib/mcpApi";

/** The sign of an own MCP server: the node on a grey tile. */
export function McpTile({ size }: { size: number }) {
  return (
    <span
      className={`grid shrink-0 place-items-center bg-card-icon-bg text-card-icon ${
        size > 28 ? "rounded-[10px]" : "rounded-lg"
      }`}
      style={{ width: size, height: size }}
    >
      <Icon name="node" size={Math.floor(size * 0.6)} />
    </span>
  );
}

/** Logo of a connector in a list; in a small menu the node has no tile. */
export default function ConnectorLogo({ row, size }: { row: AnyConnection; size: number }) {
  if (!isMcp(row)) return <BrandLogo provider={row.provider} size={size} />;
  return size > 20 ? <McpTile size={size} /> : <Icon name="node" size={size} />;
}
