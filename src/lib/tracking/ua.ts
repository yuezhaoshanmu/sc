export interface ParsedUserAgent {
  deviceType: "电脑" | "手机" | "平板" | "未知";
  osName: "Windows" | "macOS" | "Android" | "iOS" | "Linux" | "未知";
  browserName: "Chrome" | "Edge" | "Safari" | "Firefox" | "未知";
  browserVersion: string;
}

/**
 * Standard non-invasive User-Agent parser (no fingerprinting).
 */
export function parseUserAgent(ua: string | null | undefined): ParsedUserAgent {
  if (!ua || !ua.trim()) {
    return {
      deviceType: "未知",
      osName: "未知",
      browserName: "未知",
      browserVersion: "",
    };
  }

  const s = ua;

  // Device type
  let deviceType: ParsedUserAgent["deviceType"] = "未知";
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(s)) {
    deviceType = "平板";
  } else if (/Mobile|iPhone|iPod|Android.*Mobile|Windows Phone|BlackBerry/i.test(s)) {
    deviceType = "手机";
  } else if (/Windows NT|Macintosh|X11|Linux x86_64|CrOS/i.test(s)) {
    deviceType = "电脑";
  }

  // Operating System
  let osName: ParsedUserAgent["osName"] = "未知";
  if (/iPhone|iPad|iPod/i.test(s)) {
    osName = "iOS";
  } else if (/Android/i.test(s)) {
    osName = "Android";
  } else if (/Windows NT|Win64|WOW64/i.test(s)) {
    osName = "Windows";
  } else if (/Macintosh|Mac OS X/i.test(s)) {
    osName = "macOS";
  } else if (/Linux/i.test(s)) {
    osName = "Linux";
  }

  // Browser & Version (order matters: Edge -> Chrome -> Firefox -> Safari)
  let browserName: ParsedUserAgent["browserName"] = "未知";
  let browserVersion = "";

  const edgeMatch = s.match(/Edg(?:A|iOS)?\/([\d.]+)/);
  const firefoxMatch = s.match(/Firefox\/([\d.]+)/) || s.match(/FxiOS\/([\d.]+)/);
  const chromeMatch = s.match(/(?:Chrome|CriOS)\/([\d.]+)/);
  const safariMatch = s.match(/Version\/([\d.]+).*Safari/);

  if (edgeMatch) {
    browserName = "Edge";
    browserVersion = edgeMatch[1].split(".").slice(0, 2).join(".");
  } else if (firefoxMatch) {
    browserName = "Firefox";
    browserVersion = firefoxMatch[1].split(".").slice(0, 2).join(".");
  } else if (chromeMatch && !/OPR|Opera/i.test(s)) {
    browserName = "Chrome";
    browserVersion = chromeMatch[1].split(".").slice(0, 2).join(".");
  } else if (safariMatch || (/Safari\//i.test(s) && !/Chrome|Chromium/i.test(s))) {
    browserName = "Safari";
    browserVersion = safariMatch ? safariMatch[1].split(".").slice(0, 2).join(".") : "";
  }

  return { deviceType, osName, browserName, browserVersion };
}
