
/**
 * @file route.ts
 * @description Retrieves persisted history for an approved monitor.
 *
 * Endpoint:
 * GET /api/monitors/{monitorId}/history?limit=25
 *
 * Architecture:
 * Browser -> Next.js Route Handler -> Local Check Store
 *
 * Security:
 * - Reject unknown monitor identifiers.
 * - Bound the history query size.
 * - Return only monitoring observations, not server internals.
 *
 * Future cloud deployment:
 * AWS will query DynamoDB by monitor partition key.
 * Azure will query an equivalent storage partition.
 */

import { NextRequest, NextResponse } from "next/server";

import { getCheckHistory } from "@/lib/check-store";
import { initialMonitors } from "@/lib/mock-monitors";

interface RouteContext {
  params: Promise<{ monitorId: string }>;
}

const validMonitorIds = new Set(
  initialMonitors.map((monitor) => monitor.id)
);

/**
 * Read historical observations for one predefined website.
 *
 * In Next.js 16 App Router, dynamic route params are asynchronous
 * and must be awaited before accessing their properties.
 */
export async function GET(
  request: NextRequest,
  context: RouteContext
) {
  const { monitorId } = await context.params;

  if (!validMonitorIds.has(monitorId)) {
    return NextResponse.json(
      { error: "Monitor not found." },
      { status: 404 }
    );
  }

  const limitInput = request.nextUrl.searchParams.get("limit");
  const parsedLimit = limitInput === null ? 25 : Number(limitInput);

  if (
    !Number.isInteger(parsedLimit) ||
    parsedLimit < 1 ||
    parsedLimit > 100
  ) {
    return NextResponse.json(
      { error: "Limit must be an integer between 1 and 100." },
      { status: 400 }
    );
  }

  try {
    const checks = await getCheckHistory(monitorId, parsedLimit);

    return NextResponse.json(
      {
        monitorId,
        count: checks.length,
        checks,
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    console.error("Failed to retrieve monitor history", {
      monitorId,
      error: error instanceof Error ? error.message : "Unknown",
    });

    return NextResponse.json(
      { error: "Unable to retrieve monitoring history." },
      { status: 500 }
    );
  }
}
