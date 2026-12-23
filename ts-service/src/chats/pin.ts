import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

/** The PIN is stored only as a slow, salted scrypt hash. */
const COST = 2 ** 16;
const BLOCK = 8;
const PARALLEL = 1;
const LENGTH = 32;

function derive(pin: string, salt: Buffer, cost: number, block: number, parallel: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(pin, salt, LENGTH, { N: cost, r: block, p: parallel, maxmem: 256 * cost * block }, (error, hash) =>
      error === null ? resolve(hash) : reject(error),
    );
  });
}

export async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await derive(pin, salt, COST, BLOCK, PARALLEL);
  return ["scrypt", COST, BLOCK, PARALLEL, salt.toString("base64url"), hash.toString("base64url")].join("$");
}

export async function checkPin(pin: string, stored: string): Promise<boolean> {
  const [kind, cost, block, parallel, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || salt === undefined || hash === undefined) return false;
  const wanted = Buffer.from(hash, "base64url");
  const got = await derive(pin, Buffer.from(salt, "base64url"), Number(cost), Number(block), Number(parallel));
  return wanted.length === got.length && timingSafeEqual(wanted, got);
}
