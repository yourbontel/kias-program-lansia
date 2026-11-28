import crypto from "node:crypto";

export const COOKIE_NAME = "kias_superadmin_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 jam

export function sha256Buffer(value) {
  return crypto.createHash("sha256").update(String(value), "utf8").digest();
}

export function safeEqualText(a, b) {
  return crypto.timingSafeEqual(sha256Buffer(a), sha256Buffer(b));
}

export function getSigningSecret(username, passwordMaterial) {
  const explicit = String(process.env.SESSION_SECRET || "").trim();
  if (explicit) return explicit;
  return crypto
    .createHmac("sha256", "kias-superadmin-session-fallback-v1")
    .update(`${username}:${passwordMaterial}`)
    .digest("hex");
}

export function verifyPassword(inputPassword) {
  const hashSpec = String(process.env.SUPERADMIN_PASSWORD_HASH || "").trim();
  if (hashSpec.startsWith("scrypt:")) {
    const parts = hashSpec.split(":");
    if (parts.length !== 3) return false;
    const [, saltHex, derivedHex] = parts;
    const expected = Buffer.from(derivedHex, "hex");
    const actual = crypto.scryptSync(String(inputPassword), Buffer.from(saltHex, "hex"), expected.length);
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  }
  const plainSecret = String(process.env.SUPERADMIN_PASSWORD || "");
  if (!plainSecret) return false;
  return safeEqualText(inputPassword, plainSecret);
}

export function getAuthConfig() {
  const username = String(process.env.SUPERADMIN_USERNAME || "").trim();
  const passwordMaterial =
    String(process.env.SUPERADMIN_PASSWORD_HASH || "").trim() ||
    String(process.env.SUPERADMIN_PASSWORD || "");
  const configured = Boolean(username && passwordMaterial);
  const signingSecret = configured ? getSigningSecret(username, passwordMaterial) : "";
  return { configured, username, signingSecret };
}

export function signSessionToken(payload, secret) {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifySessionToken(token, secret) {
  if (!token || !secret) return null;
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return null;
  const body = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!body || !sig) return null;

  const expectedSig = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  if (sig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig, "utf8"), Buffer.from(expectedSig, "utf8"))) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!payload || payload.role !== "superadmin" || typeof payload.exp !== "number") return null;
    if (Math.floor(Date.now() / 1000) >= payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  cookieHeader.split(";").forEach((part) => {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) return;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  });
  return out;
}

export function getAuthenticatedSuperadmin(request) {
  const cfg = getAuthConfig();
  if (!cfg.configured) return { configured: false, session: null };
  const cookies = parseCookies(request.headers.get("cookie") || "");
  const session = verifySessionToken(cookies[COOKIE_NAME], cfg.signingSecret);
  return { configured: true, session };
}

export function isHttpsRequest(request) {
  const proto = request.headers.get("x-forwarded-proto");
  if (proto) return proto.split(",")[0].trim() === "https";
  return String(request.url || "").startsWith("https:");
}

export function buildCookieHeader(value, maxAgeSeconds, secure) {
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders
    }
  });
}
