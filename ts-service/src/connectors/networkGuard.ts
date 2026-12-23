import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

/**
 * Private address block (plan B4, R7). DNS is resolved on the server on EVERY
 * connect, every returned IPv4/IPv6 address is checked, and the driver then
 * connects to the checked address (no second lookup, so no DNS rebinding).
 */

const blocked = new BlockList();
// IPv4
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16], // link-local, includes 169.254.169.254 metadata
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blocked.addSubnet(net, prefix, "ipv4");
}
// IPv6
for (const [net, prefix] of [
  ["::", 128],
  ["::1", 128],
  // IPv4-mapped (::ffff:0:0/96) and NAT64 (64:ff9b::/96) are checked as
  // IPv4 in isBlockedAddress: a BlockList v6 rule over them would also match
  // every plain IPv4 address.
  ["100::", 64],
  ["2001::", 23],
  ["2001:db8::", 32],
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["fec0::", 10],
  ["ff00::", 8], // multicast
  ["fd00:ec2::254", 128], // AWS metadata over IPv6
] as const) {
  blocked.addSubnet(net, prefix, "ipv6");
}

export function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return blocked.check(address, "ipv4");
  if (family === 6) {
    const mapped = /^(?:::ffff:|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
    if (mapped?.[1] !== undefined) return blocked.check(mapped[1], "ipv4");
    const hex = /^(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(address);
    if (hex?.[1] !== undefined && hex[2] !== undefined) {
      const high = parseInt(hex[1], 16);
      const low = parseInt(hex[2], 16);
      return blocked.check(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`, "ipv4");
    }
    return blocked.check(address, "ipv6");
  }
  return true;
}

export class NetworkGuardError extends Error {
  constructor(
    readonly code: "private_address" | "host_not_found",
    message: string,
  ) {
    super(message);
    this.name = "NetworkGuardError";
  }
}

export type ResolvedAddress = { address: string; family: 4 | 6 };
export type Resolver = (host: string) => Promise<ResolvedAddress[]>;

export const systemResolver: Resolver = async (host) => {
  const results = await lookup(host, { all: true, verbatim: true });
  return results.map((entry) => ({
    address: entry.address,
    family: entry.family === 6 ? 6 : 4,
  }));
};

/**
 * Resolves the host and returns the address to connect to. Throws when any
 * address is private/reserved (a host must not mix public and private).
 * IPv4 is preferred because most serverless hosts have no IPv6 egress.
 */
export async function resolveSafeAddress(
  host: string,
  resolver: Resolver = systemResolver,
): Promise<ResolvedAddress> {
  let addresses: ResolvedAddress[];
  if (isIP(host) !== 0) {
    addresses = [{ address: host, family: isIP(host) === 6 ? 6 : 4 }];
  } else {
    try {
      addresses = await resolver(host);
    } catch {
      throw new NetworkGuardError("host_not_found", "The host could not be found.");
    }
  }
  if (addresses.length === 0) {
    throw new NetworkGuardError("host_not_found", "The host could not be found.");
  }
  if (addresses.some((entry) => isBlockedAddress(entry.address))) {
    throw new NetworkGuardError(
      "private_address",
      "Private or internal addresses are not allowed.",
    );
  }
  return addresses.find((entry) => entry.family === 4) ?? addresses[0]!;
}
