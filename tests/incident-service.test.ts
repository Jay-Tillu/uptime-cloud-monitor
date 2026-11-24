/**
 * @file incident-service.test.ts
 * @description Automated tests for monitoring incident transitions.
 *
 * Test objectives:
 * - Verify the consecutive-failure threshold.
 * - Prevent duplicate incidents during sustained outages.
 * - Validate incident resolution and subsequent outages.
 * - Verify deterministic reconstruction from persisted records.
 * - Ensure monitoring targets remain logically isolated.
 *
 * These tests use in-memory fixtures only.
 * No real websites are contacted.
 * No local monitoring history is modified.
 * No cloud infrastructure is required.
 */

import { describe, expect, it } from "vitest";

import { analyzeIncidents } from "../src/lib/incident-service";

import type { CheckRecord } from "../src/lib/check-store";

/**
 * Generate a deterministic recorded observation.
 *
 * Fixed timestamps and record IDs make tests reproducible
 * across machines and CI environments.
 */
function makeCheck(
  monitorId: string,
  id: string,
  status: "UP" | "DOWN",
  minute: number,
): CheckRecord {
  return {
    id,
    monitorId,
    status,
    statusCode: status === "UP" ? 200 : 503,
    responseTime: status === "UP" ? 150 : 900,
    checkedAt: new Date(Date.UTC(2026, 10, 23, 10, minute)).toISOString(),
    errorType: null,
  };
}

describe("Incident detection state machine", () => {
  it("returns no incident when there are no checks", () => {
    const result = analyzeIncidents("3", []);

    expect(result.totalIncidents).toBe(0);
    expect(result.openIncident).toBeNull();
    expect(result.consecutiveFailures).toBe(0);
    expect(result.pendingFailure).toBe(false);
  });

  it("does not open an incident after one failed check", () => {
    const checks = [makeCheck("3", "failure-1", "DOWN", 0)];

    const result = analyzeIncidents("3", checks);

    expect(result.totalIncidents).toBe(0);
    expect(result.openIncident).toBeNull();
    expect(result.pendingFailure).toBe(true);
    expect(result.consecutiveFailures).toBe(1);
  });

  it("opens an incident after two consecutive failures", () => {
    const checks = [
      makeCheck("3", "failure-1", "DOWN", 0),
      makeCheck("3", "failure-2", "DOWN", 1),
    ];

    const result = analyzeIncidents("3", checks);

    expect(result.totalIncidents).toBe(1);
    expect(result.openIncident?.status).toBe("OPEN");
    expect(result.openIncident?.id).toBe("failure-2");
    expect(result.openIncident?.failedChecks).toBe(2);

    expect(result.openIncident?.startedAt).toBe(checks[0].checkedAt);

    expect(result.openIncident?.detectedAt).toBe(checks[1].checkedAt);
  });

  it("does not create duplicate incidents during an outage", () => {
    const checks = [
      makeCheck("3", "failure-1", "DOWN", 0),
      makeCheck("3", "failure-2", "DOWN", 1),
      makeCheck("3", "failure-3", "DOWN", 2),
      makeCheck("3", "failure-4", "DOWN", 3),
    ];

    const result = analyzeIncidents("3", checks);

    expect(result.totalIncidents).toBe(1);
    expect(result.incidents).toHaveLength(1);
    expect(result.openIncident?.failedChecks).toBe(4);
    expect(result.consecutiveFailures).toBe(4);
  });

  it("resolves an incident after a successful check", () => {
    const checks = [
      makeCheck("3", "failure-1", "DOWN", 0),
      makeCheck("3", "failure-2", "DOWN", 1),
      makeCheck("3", "recovery-1", "UP", 2),
    ];

    const result = analyzeIncidents("3", checks);

    expect(result.totalIncidents).toBe(1);
    expect(result.resolvedIncidents).toBe(1);
    expect(result.openIncident).toBeNull();

    expect(result.incidents[0].status).toBe("RESOLVED");
    expect(result.incidents[0].resolvedAt).toBe(checks[2].checkedAt);

    // Duration is the observed interval between the first
    // failed check and the first recovery observation.
    expect(result.incidents[0].durationMs).toBe(120000);
  });

  it("does not create repeated recoveries from healthy checks", () => {
    const checks = [
      makeCheck("3", "failure-1", "DOWN", 0),
      makeCheck("3", "failure-2", "DOWN", 1),
      makeCheck("3", "recovery-1", "UP", 2),
      makeCheck("3", "healthy-1", "UP", 3),
      makeCheck("3", "healthy-2", "UP", 4),
    ];

    const result = analyzeIncidents("3", checks);

    expect(result.totalIncidents).toBe(1);
    expect(result.resolvedIncidents).toBe(1);
    expect(result.openIncident).toBeNull();
    expect(result.consecutiveFailures).toBe(0);
  });

  it("clears a pending failure when the next check succeeds", () => {
    const checks = [
      makeCheck("3", "failure-1", "DOWN", 0),
      makeCheck("3", "recovery-1", "UP", 1),
    ];

    const result = analyzeIncidents("3", checks);

    expect(result.totalIncidents).toBe(0);
    expect(result.openIncident).toBeNull();
    expect(result.pendingFailure).toBe(false);
    expect(result.consecutiveFailures).toBe(0);
  });

  it("opens a new incident after recovery and another outage", () => {
    const checks = [
      makeCheck("3", "failure-1", "DOWN", 0),
      makeCheck("3", "failure-2", "DOWN", 1),
      makeCheck("3", "recovery-1", "UP", 2),
      makeCheck("3", "failure-3", "DOWN", 3),
      makeCheck("3", "failure-4", "DOWN", 4),
    ];

    const result = analyzeIncidents("3", checks);

    expect(result.totalIncidents).toBe(2);
    expect(result.resolvedIncidents).toBe(1);
    expect(result.openIncident?.status).toBe("OPEN");
    expect(result.openIncident?.id).toBe("failure-4");

    // The API returns incident history newest first.
    expect(result.incidents[0].status).toBe("OPEN");
    expect(result.incidents[1].status).toBe("RESOLVED");
  });

  it("isolates incidents between monitoring targets", () => {
    const checks = [
      makeCheck("3", "test-failure-1", "DOWN", 0),
      makeCheck("1", "portfolio-up", "UP", 1),
      makeCheck("3", "test-failure-2", "DOWN", 2),
      makeCheck("2", "toolkit-up", "UP", 3),
    ];

    const testServer = analyzeIncidents("3", checks);
    const portfolio = analyzeIncidents("1", checks);

    expect(testServer.totalIncidents).toBe(1);
    expect(testServer.openIncident?.status).toBe("OPEN");

    expect(portfolio.totalIncidents).toBe(0);
    expect(portfolio.openIncident).toBeNull();
  });

  it("produces identical results regardless of input order", () => {
    const checks = [
      makeCheck("3", "failure-1", "DOWN", 0),
      makeCheck("3", "failure-2", "DOWN", 1),
      makeCheck("3", "recovery-1", "UP", 2),
      makeCheck("3", "failure-3", "DOWN", 3),
    ];

    const chronological = analyzeIncidents("3", checks);

    const reversed = analyzeIncidents("3", [...checks].reverse());

    expect(reversed).toEqual(chronological);
  });

  it("does not mutate the stored observations", () => {
    const checks = [
      makeCheck("3", "failure-1", "DOWN", 0),
      makeCheck("3", "failure-2", "DOWN", 1),
    ];

    const original = structuredClone(checks);

    analyzeIncidents("3", checks);

    expect(checks).toEqual(original);
  });
});
