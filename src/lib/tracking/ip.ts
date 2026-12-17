import net from "net";

/**
 * Extract client IP strictly from trusted server-side proxy headers (Vercel official headers).
 * Priority: x-vercel-forwarded-for -> x-real-ip -> x-forwarded-for (first valid IP).
 * Never trusts client body values. Supports IPv4 and IPv6.
 */
export function extractTrustedClientIp(headers: Headers): string | null {
  const candidates = [
    headers.get("x-vercel-forwarded-for"),
    headers.get("x-real-ip"),
    headers.get("x-forwarded-for"),
  ];

  for (const raw of candidates) {
    if (!raw) continue;
    const first = raw.split(",")[0]?.trim();
    if (!first) continue;
    // Strip IPv4-mapped IPv6 prefix ::ffff:
    const cleaned = first.startsWith("::ffff:") ? first.slice(7) : first;
    if (net.isIP(cleaned) !== 0) {
      return cleaned;
    }
  }

  return null;
}

/**
 * Mask an IPv4 or IPv6 address for default display in admin tables.
 * Example: 112.45.88.19 -> 112.45.*.*
 * Example: 2409:8a1e:3b20:1::1 -> 2409:8a1e:*:*:*:*
 */
export function maskIpAddress(ip: string | null | undefined): string {
  if (!ip) return "未知";
  const cleaned = ip.trim();
  if (net.isIPv4(cleaned)) {
    const parts = cleaned.split(".");
    return `${parts[0]}.${parts[1]}.*.*`;
  }
  if (net.isIPv6(cleaned)) {
    const parts = cleaned.split(":").filter((p) => p.length > 0);
    if (parts.length >= 2) {
      return `${parts[0]}:${parts[1]}:*:*`;
    }
    return "IPv6 (已脱敏)";
  }
  return "未知";
}
