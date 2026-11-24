/**
 * @file incident-service.ts
 * @description Deterministic incident detection and recovery logic.
 *
 * Responsibilities:
 * - Analyze stored health-check observations chronologically.
 * - Open an incident after two consecutive failed checks.
 * - Resolve an open incident after a successful check.
 * - Preserve pending failures without mislabeling them as incidents.
 * - Reconstruct incident history from persisted observations.
 *
 * Architecture:
 * Persisted Check Records -> Incident State Machine -> Incident History
 *
 * Design decisions:
 * - Incident detection is independent of Next.js and cloud providers.
 * - No additional mutable incident database is required in this lab.
 * - Incident IDs are derived from the confirming failure record.
 * - Repeated failures do not create duplicate incidents.
 * - Successful checks reset the consecutive-failure counter.
 *
 * Limitations:
 * - Incident duration is observation-based, not exact outage duration.
 * - The check store retains the newest 1,000 records per monitor.
 * - Historical incidents outside that retention window are unavailable.
 * - Reliable notification delivery will require a persisted event
 *   or outbox mechanism during the cloud integration phase.
 */

import type { CheckRecord } from "@/lib/check-store";

export type IncidentStatus = "OPEN" | "RESOLVED";

export interface Incident {
  id: string;
  monitorId: string;
  status: IncidentStatus;

  // First failed observation in the confirmed failure sequence.
  startedAt: string;

  // Second consecutive failure that confirmed the incident.
  detectedAt: string;

  // First successful observation after the confirmed incident.
  resolvedAt: string | null;

  // Elapsed time between first failure and recovery observation.
  durationMs: number | null;

  // Number of failed observations belonging to this incident.
  failedChecks: number;
}

export interface IncidentSummary {
  monitorId: string;
  openIncident: Incident | null;
  incidents: Incident[];
  totalIncidents: number;
  resolvedIncidents: number;
  consecutiveFailures: number;
  pendingFailure: boolean;
}

const FAILURE_THRESHOLD = 2;

/**
 * Build the incident history from persisted check observations.
 *
 * The state machine accepts records in any order and sorts them
 * chronologically before evaluating status transitions.
 *
 * A single failure is pending, not an incident.
 * The second consecutive failure confirms the incident.
 */
export function analyzeIncidents(
  monitorId: string,
  records: CheckRecord[],
): IncidentSummary {
  const checks = records
    .filter((record) => record.monitorId === monitorId)
    .sort((a, b) => {
      const timeDifference = Date.parse(a.checkedAt) - Date.parse(b.checkedAt);

      return timeDifference || a.id.localeCompare(b.id);
    });

  const incidents: Incident[] = [];

  let consecutiveFailures = 0;
  let firstFailureAt: string | null = null;
  let currentIncident: Incident | null = null;

  for (const check of checks) {
    if (check.status === "DOWN") {
      consecutiveFailures++;

      if (consecutiveFailures === 1) {
        firstFailureAt = check.checkedAt;
      }

      // An incident opens only when the configured threshold
      // is reached. Further failures update the same incident.
      if (
        consecutiveFailures === FAILURE_THRESHOLD &&
        currentIncident === null
      ) {
        currentIncident = {
          id: check.id,
          monitorId,
          status: "OPEN",
          startedAt: firstFailureAt ?? check.checkedAt,
          detectedAt: check.checkedAt,
          resolvedAt: null,
          durationMs: null,
          failedChecks: FAILURE_THRESHOLD,
        };

        incidents.push(currentIncident);
      } else if (currentIncident !== null) {
        currentIncident.failedChecks++;
      }

      continue;
    }

    // The first successful observation closes an open incident.
    // A success after only one failure simply clears the pending
    // failure state without creating an incident.
    if (currentIncident !== null) {
      currentIncident.status = "RESOLVED";
      currentIncident.resolvedAt = check.checkedAt;

      currentIncident.durationMs = Math.max(
        0,
        Date.parse(check.checkedAt) - Date.parse(currentIncident.startedAt),
      );

      currentIncident = null;
    }

    consecutiveFailures = 0;
    firstFailureAt = null;
  }

  return {
    monitorId,
    openIncident: currentIncident,
    incidents: [...incidents].reverse(),
    totalIncidents: incidents.length,
    resolvedIncidents: incidents.filter(
      (incident) => incident.status === "RESOLVED",
    ).length,
    consecutiveFailures,
    pendingFailure: consecutiveFailures > 0 && currentIncident === null,
  };
}
