/**
 * @file health-check-service.ts
 * @description Core website availability probing logic.
 *
 * Responsibilities:
 * - Execute HTTP requests against approved monitoring targets.
 * - Measure request latency.
 * - Classify HTTP failures, timeouts and network errors.
 * - Produce a normalized observation ready for persistence.
 *
 * Architecture:
 * API Adapter -> Health Check Service -> Target Website
 *
 * Design decisions:
 * - A probe does not write to the database.
 * - Storage and HTTP response handling are separate concerns.
 * - Redirects are not followed automatically.
 * - HTTP 2xx responses are considered healthy.
 * - Transport errors generate DOWN observations without
 *   exposing internal exception details to API consumers.
 *
 * Cloud portability:
 * The service contains no Next.js request or response types.
 * It can be reused when adapting the backend to AWS Lambda
 * or Azure Functions.
 */

import "server-only";

import type { CheckErrorType, NewCheckRecord } from "@/lib/check-store";

const REQUEST_TIMEOUT_MS = 8000;

/**
 * Classify a failed HTTP probe.
 *
 * A timeout is different from a general network error.
 * Both represent unsuccessful monitoring observations.
 */
function classifyError(error: unknown): CheckErrorType {
  if (
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  ) {
    return "TIMEOUT";
  }

  return "NETWORK_ERROR";
}

/**
 * Check a monitoring target and return one normalized result.
 *
 * @param monitorId - Server-approved monitor identifier.
 * @param url - Destination resolved from server-side configuration.
 * @returns Completed observation without a persistence identifier.
 */
export async function probeWebsite(
  monitorId: string,
  url: string,
): Promise<NewCheckRecord> {
  const startedAt = performance.now();

  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        "User-Agent": "Uptime-Lab-Monitor/1.0",
      },
    });

    const responseTime = Math.round(performance.now() - startedAt);

    // The monitoring service only needs the HTTP response status.
    // Downloading full HTML pages would waste time and bandwidth.
    await response.body?.cancel();

    return {
      monitorId,
      status: response.ok ? "UP" : "DOWN",
      statusCode: response.status,
      responseTime,
      checkedAt: new Date().toISOString(),
      errorType: null,
    };
  } catch (error) {
    const responseTime = Math.round(performance.now() - startedAt);

    const errorType = classifyError(error);

    // Detailed transport diagnostics remain in server logs.
    console.error("Website probe failed", {
      monitorId,
      errorType,
      message:
        error instanceof Error ? error.message : "Unknown transport error",
    });

    return {
      monitorId,
      status: "DOWN",
      statusCode: null,
      responseTime,
      checkedAt: new Date().toISOString(),
      errorType,
    };
  }
}
