import { handleUpload } from "@vercel/blob/client";
import { getAuthenticatedSuperadmin, jsonResponse } from "./_auth-utils.mjs";

const ALLOWED_TYPES = [
  "application/pdf",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/html"
];

export async function POST(request) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return jsonResponse({ ok: false, error: "Payload upload tidak valid." }, 400);
    }

    const isCallback = body.type === "blob.upload-completed";
    if (!isCallback) {
      const { session } = getAuthenticatedSuperadmin(request);
      if (!session) {
        return jsonResponse({ ok: false, error: "Akses ditolak. Login sebagai Superadmin terlebih dahulu." }, 401);
      }
    }

    if (!process.env.BLOB_READ_WRITE_TOKEN && !(process.env.VERCEL_OIDC_TOKEN && process.env.BLOB_STORE_ID)) {
      return jsonResponse({ ok: false, error: "Konfigurasi storage Vercel Blob belum tersedia." }, 503);
    }

    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        const { session } = getAuthenticatedSuperadmin(request);
        if (!session) {
          throw new Error("Akses ditolak. Login sebagai Superadmin terlebih dahulu.");
        }
        if (!String(pathname || "").startsWith("presentations/files/")) {
          throw new Error("Lokasi file tidak diizinkan.");
        }
        return {
          allowedContentTypes: ALLOWED_TYPES,
          maximumSizeInBytes: 50 * 1024 * 1024,
          addRandomSuffix: true,
          tokenPayload: JSON.stringify({ sub: session.sub })
        };
      }
    });

    return jsonResponse(result);
  } catch (err) {
    console.error("[api/presentations-upload POST]", err);
    const msg = err?.message || "Gagal memproses upload presentasi.";
    const status = msg.includes("Akses ditolak") ? 401 : 400;
    return jsonResponse({ ok: false, error: msg }, status);
  }
}
