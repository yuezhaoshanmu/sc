import { describe, expect, it } from "vitest";
import {
  normalizeUsername,
  usernameToInternalEmail,
  validatePassword,
  validateUsername,
} from "@/lib/supabase/auth-helpers";
import { generateRecoveryCode, hashRecoveryCode, verifyRecoveryCode } from "@/lib/recovery";
import { extractTrustedClientIp, maskIpAddress } from "@/lib/tracking/ip";
import { parseUserAgent } from "@/lib/tracking/ua";
import { checkRateLimit, resetRateLimit } from "@/lib/tracking/rate-limit";

describe("Auth Rules, Recovery Codes, IP/UA Parsing & Rate Limiting", () => {
  it("blocks reserved admin username missa (case-insensitive) for normal registration", () => {
    expect(validateUsername("missa").valid).toBe(false);
    expect(validateUsername("MISSA").valid).toBe(false);
    expect(validateUsername("Missa").valid).toBe(false);
    expect(validateUsername("missa", { allowReservedAdmin: true }).valid).toBe(true);
  });

  it("supports Chinese, English, digits, underscore (2-20 chars) and case-insensitive mapping", () => {
    expect(validateUsername("专升本冲刺_2026").valid).toBe(true);
    expect(validateUsername("a").valid).toBe(false);
    expect(validateUsername("bad@name").valid).toBe(false);
    expect(normalizeUsername("Alice_JX")).toBe("alice_jx");
    expect(usernameToInternalEmail("alice_jx")).toBe(
      usernameToInternalEmail(normalizeUsername("ALICE_JX"))
    );
    expect(validatePassword("1234567").valid).toBe(false);
    expect(validatePassword("12345678").valid).toBe(true);
  });

  it("generates and verifies salted one-time recovery codes securely", () => {
    const code = generateRecoveryCode();
    expect(code).toMatch(/^LEXI-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const { hash, salt } = hashRecoveryCode(code);
    expect(hash).not.toContain(code);
    expect(verifyRecoveryCode(code, hash, salt)).toBe(true);
    expect(verifyRecoveryCode(code.toLowerCase(), hash, salt)).toBe(true);
    expect(verifyRecoveryCode("LEXI-AAAA-BBBB-CCCC", hash, salt)).toBe(false);
  });

  it("extracts trusted Vercel IPv4/IPv6 headers and masks IPs properly", () => {
    const h1 = new Headers({ "x-vercel-forwarded-for": "112.45.88.19, 10.0.0.1" });
    expect(extractTrustedClientIp(h1)).toBe("112.45.88.19");
    expect(maskIpAddress("112.45.88.19")).toBe("112.45.*.*");

    const h2 = new Headers({ "x-real-ip": "2409:8a1e:3b20:1::1" });
    expect(extractTrustedClientIp(h2)).toBe("2409:8a1e:3b20:1::1");
    expect(maskIpAddress("2409:8a1e:3b20:1::1")).toBe("2409:8a1e:*:*");

    const hBad = new Headers({ "x-forwarded-for": "not-an-ip" });
    expect(extractTrustedClientIp(hBad)).toBeNull();
  });

  it("parses standard desktop/mobile/tablet User-Agents cleanly", () => {
    const winChrome = parseUserAgent(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"
    );
    expect(winChrome).toEqual({
      deviceType: "电脑",
      osName: "Windows",
      browserName: "Chrome",
      browserVersion: "134.0",
    });

    const iosSafari = parseUserAgent(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1"
    );
    expect(iosSafari.deviceType).toBe("手机");
    expect(iosSafari.osName).toBe("iOS");
    expect(iosSafari.browserName).toBe("Safari");

    expect(parseUserAgent("").deviceType).toBe("未知");
  });

  it("enforces login rate limiting", () => {
    const key = "test:login:user1";
    resetRateLimit(key);
    expect(checkRateLimit(key, 2, 60).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 60).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 60).allowed).toBe(false);
    resetRateLimit(key);
  });
});
