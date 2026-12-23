import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Connection-string vault (plan B4): AES-256-GCM with a 32-byte key from the
 * backend `.env` (DB_CONNECTOR_KEY). A random 12-byte IV per secret, the auth
 * tag is stored, and `key_id` names the key so it can be rotated later.
 * Plain text is only ever returned inside the backend (tool runner, test).
 */

export const DB_CONNECTOR_KEY_ENV = "DB_CONNECTOR_KEY";
const IV_BYTES = 12;

export type EncryptedSecret = {
  ciphertext: string;
  iv: string;
  tag: string;
  key_id: string;
};

export class ConnectorKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConnectorKeyError";
  }
}

/**
 * Reads the key: 64 hex chars or base64 of exactly 32 bytes. Never logs or
 * returns the value in an error.
 */
export function parseConnectorKey(raw: string | undefined): Buffer {
  const value = raw?.trim() ?? "";
  if (value.length === 0) {
    throw new ConnectorKeyError(
      `${DB_CONNECTOR_KEY_ENV} is not configured in ts-service/.env.`,
    );
  }
  let key: Buffer | null = null;
  if (/^[0-9a-fA-F]{64}$/.test(value)) {
    key = Buffer.from(value, "hex");
  } else if (/^[A-Za-z0-9+/_-]+={0,2}$/.test(value)) {
    const decoded = Buffer.from(value, "base64");
    if (decoded.length === 32) key = decoded;
  }
  if (key === null || key.length !== 32) {
    throw new ConnectorKeyError(
      `${DB_CONNECTOR_KEY_ENV} must be 32 bytes (64 hex characters or base64).`,
    );
  }
  return key;
}

/** Short, non-secret fingerprint of the key, stored as key_id. */
export function keyIdFor(key: Buffer): string {
  return `k1-${createHash("sha256").update(key).digest("hex").slice(0, 12)}`;
}

export class SecretVault {
  private readonly keyId: string;

  constructor(private readonly key: Buffer) {
    if (key.length !== 32) {
      throw new ConnectorKeyError("The connector key must be 32 bytes.");
    }
    this.keyId = keyIdFor(key);
  }

  static fromEnv(raw: string | undefined): SecretVault {
    return new SecretVault(parseConnectorKey(raw));
  }

  get currentKeyId(): string {
    return this.keyId;
  }

  encrypt(plain: string): EncryptedSecret {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return {
      ciphertext: ciphertext.toString("base64"),
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      key_id: this.keyId,
    };
  }

  decrypt(secret: EncryptedSecret): string {
    if (secret.key_id !== this.keyId) {
      throw new ConnectorKeyError("The connection was saved with a different key.");
    }
    const decipher = createDecipheriv(
      "aes-256-gcm",
      this.key,
      Buffer.from(secret.iv, "base64"),
    );
    decipher.setAuthTag(Buffer.from(secret.tag, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(secret.ciphertext, "base64")),
      decipher.final(),
    ]).toString("utf8");
  }
}
