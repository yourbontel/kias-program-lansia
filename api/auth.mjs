import crypto from "node:crypto";

const COOKIE_NAME = "kias_superadmin_session";
const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 jam

function sha256Buffer(value) {
  return crypto.createHash("sha256").update(String(value), "utf8").digest();
}

function safeEqualText(a, b) {
  return crypto.timingSafeEqual(sha256Buffer(a), sha256Buffer(b));
}

function getSigningSecret(username, passwordMaterial) {
  const explicit = String(process.env.SESSION_SECRET || "").trim();
  if (explicit) return explicit;
  return crypto
    .createHmac("sha256", "kias-superadmin-session-fallback-v1")
    .update(`${username}:${passwordMaterial}`)
    .digest("hex");
}

function verifyPassword(inputPassword) {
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

function getAuthConfig() {
  const username = String(process.env.SUPERADMIN_USERNAME || "").trim();
  const passwordMaterial =
    String(process.env.SUPERADMIN_PASSWORD_HASH || "").trim() ||
    String(process.env.SUPERADMIN_PASSWORD || "");
  const configured = Boolean(username && passwordMaterial);
  const signingSecret = configured ? getSigningSecret(username, passwordMaterial) : "";
  return { configured, username, signingSecret };
}

function signSessionToken(payload, secret) {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function verifySessionToken(token, secret) {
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

function parseCookies(cookieHeader) {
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

function isHttpsRequest(request) {
  const proto = request.headers.get("x-forwarded-proto");
  if (proto) return proto.split(",")[0].trim() === "https";
  return String(request.url || "").startsWith("https:");
}

function buildCookieHeader(value, maxAgeSeconds, secure) {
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

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extraHeaders
    }
  });
}

export async function GET(request) {
  try {
    const cfg = getAuthConfig();
    if (!cfg.configured) {
      return jsonResponse({
        ok: true,
        configured: false,
        authenticated: false,
        username: null,
        role: null
      });
    }

    const cookies = parseCookies(request.headers.get("cookie") || "");
    const session = verifySessionToken(cookies[COOKIE_NAME], cfg.signingSecret);
    if (!session) {
      return jsonResponse({
        ok: true,
        configured: true,
        authenticated: false,
        username: null,
        role: null
      });
    }

    return jsonResponse({
      ok: true,
      configured: true,
      authenticated: true,
      username: session.sub,
      role: session.role
    });
  } catch (err) {
    console.error("[api/auth GET]", err);
    return jsonResponse({ ok: false, error: "Gagal memeriksa sesi login." }, 500);
  }
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => null);
    const action = String(body?.action || "login").toLowerCase();
    const secure = isHttpsRequest(request);

    if (action === "logout") {
      return jsonResponse(
        { ok: true, authenticated: false },
        200,
        { "Set-Cookie": buildCookieHeader("", 0, secure) }
      );
    }

    if (action !== "login") {
      return jsonResponse({ ok: false, error: "Aksi autentikasi tidak dikenal." }, 400);
    }

    const cfg = getAuthConfig();
    if (!cfg.configured) {
      return jsonResponse(
        {
          ok: false,
          configured: false,
          error: "Akun Superadmin belum dikonfigurasi di Environment Variables server (SUPERADMIN_USERNAME dan SUPERADMIN_PASSWORD)."
        },
        503
      );
    }

    const inputUsername = String(body?.username || "").trim();
    const inputPassword = String(body?.password || "");
    if (!inputUsername || !inputPassword) {
      return jsonResponse(
        { ok: false, error: "Username dan password wajib diisi." },
        400
      );
    }

    const userMatches = safeEqualText(inputUsername.toLowerCase(), cfg.username.toLowerCase());
    const passMatches = verifyPassword(inputPassword);

    if (!userMatches || !passMatches) {
      return jsonResponse(
        { ok: false, error: "Username atau password Superadmin salah." },
        401
      );
    }

    const now = Math.floor(Date.now() / 1000);
    const token = signSessionToken(
      {
        sub: cfg.username,
        role: "superadmin",
        iat: now,
        exp: now + SESSION_TTL_SECONDS
      },
      cfg.signingSecret
    );

    return jsonResponse(
      {
        ok: true,
        configured: true,
        authenticated: true,
        username: cfg.username,
        role: "superadmin"
      },
      200,
      { "Set-Cookie": buildCookieHeader(token, SESSION_TTL_SECONDS, secure) }
    );
  } catch (err) {
    console.error("[api/auth POST]", err);
    return jsonResponse({ ok: false, error: "Terjadi kesalahan pada server autentikasi." }, 500);
  }
}
