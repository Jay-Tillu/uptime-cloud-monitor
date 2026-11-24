/**
 * @file route.ts
 * @description Read-only incident history API.
 *
 * Endpoint:
 * GET /api/monitors/{monitorId}/incidents
 *
 * Responsibilities:
 * - Validate the requested monitor.
 * - Retrieve persisted monitoring observations.
 * - Reconstruct incident transitions from those observations.
 * - Return open, resolved and pending-failure information.
 *
 * Architecture:
 * Browser -> Next.js Route Handler -> Check Store
 *                                   -> Incident State Machine
 *
 * Security:
 * - Monitor IDs must match predefined server configuration.
 * - The endpoint cannot modify monitoring results.
 * - Internal storage errors are not exposed to callers.
 *
 * Production:
 * A cloud database will replace the local check store.
 * Incident evaluation can remain a reusable domain service.
 */

import { NextResponse } from "next/server";

import { initialMonitors } from "@/lib/mock-monitors";
import { getCheckHistory } from "@/lib/check-store";
import { analyzeIncidents } from "@/lib/incident-service";

interface RouteContext {
  params: Promise<{ monitorId: string }>;
}

const validMonitorIds = new Set(initialMonitors.map((monitor) => monitor.id));

/**
 * Returns the incident state reconstructed from stored checks.
 *
 * No new health checks or incident records are created here.
 * Repeated GET requests therefore cannot trigger duplicate
 * incident transitions.
 */
export async function GET(_request: Request, context: RouteContext) {
  const { monitorId } = await context.params;

  if (!validMonitorIds.has(monitorId)) {
    return NextResponse.json({ error: "Monitor not found." }, { status: 404 });
  }

  try {
    // The local store retains at most 1,000 observations
    // per monitor. Analyze the full retained history rather
    // than only the latest ten dashboard records.
    const checks = await getCheckHistory(monitorId, 1000);

    const summary = analyzeIncidents(monitorId, checks);

    return NextResponse.json(summary, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Incident history retrieval failed", {
      monitorId,
      message:
        error instanceof Error ? error.message : "Unknown internal error",
    });

    return NextResponse.json(
      { error: "Unable to retrieve incident history." },
      { status: 500 },
    );
  }
}
