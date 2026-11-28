import { del, get, put } from "@vercel/blob";
import { getAuthenticatedSuperadmin, jsonResponse } from "./_auth-utils.mjs";

const MANIFEST_PATH = "presentations/manifest.json";

function hasBlobCredentials() {
  return Boolean(
    process.env.BLOB_READ_WRITE_TOKEN ||
    (process.env.VERCEL_OIDC_TOKEN && process.env.BLOB_STORE_ID)
  );
}

function isAllowedHttpUrl(value) {
  try {
    const u = new URL(String(value || "").trim());
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

async function readManifest() {
  if (!hasBlobCredentials()) {
    return { configured: false, items: {} };
  }
  const res = await get(MANIFEST_PATH, { access: "public", useCache: false });
  if (!res || res.statusCode !== 200 || !res.stream) {
    return { configured: true, items: {} };
  }
  const parsed = await new Response(res.stream).json().catch(() => null);
  const items = parsed && typeof parsed.items === "object" && parsed.items !== null ? parsed.items : {};
  return { configured: true, items };
}

async function writeManifest(items) {
  await put(
    MANIFEST_PATH,
    JSON.stringify({ updatedAt: new Date().toISOString(), items }, null, 2),
    {
      access: "public",
      allowOverwrite: true,
      addRandomSuffix: false,
      cacheControlMaxAge: 60,
      contentType: "application/json; charset=utf-8"
    }
  );
}

function isManagedBlobItem(item) {
  return Boolean(
    item &&
    item.mode === "upload" &&
    typeof item.url === "string" &&
    typeof item.pathname === "string" &&
    item.pathname.startsWith("presentations/files/")
  );
}

export async function GET() {
  try {
    const { configured, items } = await readManifest();
    return jsonResponse({ ok: true, blobConfigured: configured, items });
  } catch (err) {
    console.error("[api/presentations GET]", err);
    return jsonResponse({ ok: false, error: "Gagal memuat daftar presentasi." }, 500);
  }
}

export async function POST(request) {
  try {
    const { session } = getAuthenticatedSuperadmin(request);
    if (!session) {
      return jsonResponse({ ok: false, error: "Akses ditolak. Silakan login sebagai Superadmin." }, 401);
    }

    if (!hasBlobCredentials()) {
      return jsonResponse(
        { ok: false, blobConfigured: false, error: "Vercel Blob Storage belum terhubung (BLOB_READ_WRITE_TOKEN tidak tersedia)." },
        503
      );
    }

    const body = await request.json().catch(() => null);
    const action = String(body?.action || "save").toLowerCase();
    const sesiNum = Number(body?.sesi);

    if (!Number.isInteger(sesiNum) || sesiNum < 1 || sesiNum > 36) {
      return jsonResponse({ ok: false, error: "Nomor sesi harus di antara 1 sampai 36." }, 400);
    }

    if (action !== "delete" && action !== "save") {
      return jsonResponse({ ok: false, error: "Aksi presentasi tidak dikenal." }, 400);
    }

    const mode = body?.mode === "upload" ? "upload" : "link";
    const url = String(body?.url || "").trim();
    if (action === "save" && !isAllowedHttpUrl(url)) {
      return jsonResponse({ ok: false, error: "URL presentasi harus berupa tautan http:// atau https:// yang valid." }, 400);
    }

    const sesiKey = String(sesiNum);
    const { items } = await readManifest();
    const prev = items[sesiKey];

    if (action === "delete") {
      if (isManagedBlobItem(prev)) {
        await del(prev.url).catch((e) => console.error("[api/presentations del prev]", e));
      }
      delete items[sesiKey];
      await writeManifest(items);
      return jsonResponse({ ok: true, blobConfigured: true, items });
    }

    const nextItem = {
      sesi: sesiNum,
      mode,
      url,
      pathname: mode === "upload" ? String(body?.pathname || "").trim() : "",
      fileName: String(body?.fileName || "").trim().slice(0, 160),
      mimeType: String(body?.mimeType || "").trim().slice(0, 120),
      size: Number.isFinite(Number(body?.size)) ? Number(body.size) : 0,
      title: String(body?.title || "").trim().slice(0, 140),
      note: String(body?.note || "").trim().slice(0, 200),
      uploadedBy: session.sub,
      updatedAt: new Date().toISOString()
    };

    if (isManagedBlobItem(prev) && prev.url !== nextItem.url) {
      await del(prev.url).catch((e) => console.error("[api/presentations del replaced]", e));
    }

    items[sesiKey] = nextItem;
    await writeManifest(items);
    return jsonResponse({ ok: true, blobConfigured: true, item: nextItem, items });
  } catch (err) {
    console.error("[api/presentations POST]", err);
    return jsonResponse({ ok: false, error: "Gagal menyimpan data presentasi." }, 500);
  }
}
