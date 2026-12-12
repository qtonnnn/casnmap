import { NextResponse } from "next/server";
import { getDb } from "@/lib/db/connection";
import {
  isSyncInProgress,
  triggerLiveSscasnSync,
} from "@/lib/db/ensure-seeded";
import { getFilterFacets, getLatestSyncMeta } from "@/lib/db/repository";

export const dynamic = "force-dynamic";

const MANUAL_SYNC_COOLDOWN_MS = 30_000;
// Shared DB and upstream BKN API: one manual trigger per cooldown window is enough.
const globalForSyncRoute = globalThis as unknown as {
  __casnmapLastManualSyncMs?: number;
};

function isSameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    const expectedHost =
      req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    return new URL(origin).host === expectedHost;
  } catch {
    return false;
  }
}

export async function GET() {
  const db = getDb();
  return NextResponse.json({
    syncing: isSyncInProgress(),
    syncMeta: getLatestSyncMeta(db),
  });
}

export async function POST(req: Request) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(
      { ok: false, error: "Permintaan lintas origin ditolak." },
      { status: 403 }
    );
  }

  const now = Date.now();
  const retryAfterMs =
    MANUAL_SYNC_COOLDOWN_MS -
    (now - (globalForSyncRoute.__casnmapLastManualSyncMs ?? 0));
  if (retryAfterMs > 0) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Sinkronisasi baru saja dijalankan. Tunggu sebentar sebelum mencoba lagi.",
      },
      {
        status: 429,
        headers: { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) },
      }
    );
  }
  globalForSyncRoute.__casnmapLastManualSyncMs = now;

  try {
    const db = getDb();
    const result = await triggerLiveSscasnSync(db);
    const facets = getFilterFacets(db);
    return NextResponse.json({
      ok: true,
      result,
      facets,
    });
  } catch (err) {
    console.error("[POST /api/sync] Live SSCASN sync error:", err);
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Gagal menyinkronkan data live dari SSCASN BKN.",
      },
      { status: 502 }
    );
  }
}
