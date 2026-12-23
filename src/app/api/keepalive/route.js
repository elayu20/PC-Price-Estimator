import { NextResponse } from "next/server";
import { prisma } from "../../../../utils/prisma";

// Run the queries on every request instead of at build time
export const dynamic = "force-dynamic";

// GET /api/keepalive -> { ok, parts, builds }. Supabase pauses free projects
// that see little activity, so a daily Vercel cron (vercel.json) and a GitHub
// workflow call this to make real queries. Read-only, so it needs no auth
export async function GET() {
    try {
        const [parts, builds] = await Promise.all([
            prisma.part.count(),
            prisma.build.count(),
        ]);
        return NextResponse.json({ ok: true, parts, builds }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
        console.error("Keep-alive query failed:", error);
        return NextResponse.json({ ok: false, error: "Database unavailable" }, { status: 503 });
    }
}
