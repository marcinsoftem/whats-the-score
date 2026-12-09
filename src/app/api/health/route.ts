import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Liveness/readiness probe used by the Docker HEALTHCHECK. */
export function GET() {
  try {
    getDb().prepare("SELECT 1").get();
    return Response.json({ status: "ok" });
  } catch (err) {
    console.error("Health check failed:", err);
    return Response.json({ status: "error" }, { status: 503 });
  }
}
