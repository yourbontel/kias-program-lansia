import {
  SESSION_TTL_SECONDS,
  buildCookieHeader,
  getAuthConfig,
  getAuthenticatedSuperadmin,
  isHttpsRequest,
  jsonResponse,
  safeEqualText,
  signSessionToken,
  verifyPassword
} from "./_auth-utils.mjs";

export async function GET(request) {
  try {
    const { configured, session } = getAuthenticatedSuperadmin(request);
    if (!configured || !session) {
      return jsonResponse({
        ok: true,
        configured,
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
