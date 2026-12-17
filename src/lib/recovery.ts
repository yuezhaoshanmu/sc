import crypto from "crypto";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // Excludes 0/O/1/I for readability

/**
 * Generate a human-readable one-time recovery code like: LEXI-7K9P-M4XQ-2RTN
 */
export function generateRecoveryCode(): string {
  const groups: string[] = [];
  for (let g = 0; g < 3; g++) {
    let seg = "";
    const bytes = crypto.randomBytes(4);
    for (let i = 0; i < 4; i++) {
      seg += ALPHABET[bytes[i] % ALPHABET.length];
    }
    groups.push(seg);
  }
  return `LEXI-${groups.join("-")}`;
}

export function normalizeRecoveryCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[\s_]+/g, "-");
}

export function hashRecoveryCode(code: string, salt?: string): {
  hash: string;
  salt: string;
  hint: string;
} {
  const normalized = normalizeRecoveryCode(code);
  const actualSalt = salt || crypto.randomBytes(16).toString("hex");
  const hash = crypto
    .scryptSync(normalized, actualSalt, 32)
    .toString("hex");
  const hint = `${normalized.slice(0, 9)}••••${normalized.slice(-4)}`;
  return { hash, salt: actualSalt, hint };
}

export function verifyRecoveryCode(code: string, storedHash: string, storedSalt: string): boolean {
  const { hash } = hashRecoveryCode(code, storedSalt);
  const a = Buffer.from(hash, "hex");
  const b = Buffer.from(storedHash, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
