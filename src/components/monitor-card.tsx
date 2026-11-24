"use client";

/**
 * @file monitor-card.tsx
 * @description Real monitoring results and incident lifecycle UI.
 *
 * Responsibilities:
 * - Load persisted HTTP checks and incident state.
 * - Run manual checks using the POST API.
 * - Display current website health and observation statistics.
 * - Present pending failures, open incidents and recoveries.
 *
 * Architecture:
 * Browser -> Next.js API -> Check Store -> Incident Service
 *
 * Data integrity:
 * - All observations originate from real HTTP requests.
 * - Incident history is calculated from persisted records.
 * - A single failed check does not create an incident.
 * - Observed success percentage is not continuous uptime.
 *
 * Cloud migration:
 * The local API will eventually be replaced by API Gateway
 * and Lambda, without requiring a new dashboard design.
 */

import { useCallback, useEffect, useState } from "react";

import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  Globe2,
  RefreshCw,
} from "lucide-react";

import type { Monitor } from "@/types/monitor";

interface CheckRecord {
  id: string;
  monitorId: string;
  status: "UP" | "DOWN";
  statusCode: number | null;
  responseTime: number;
  checkedAt: string;
  errorType: "TIMEOUT" | "NETWORK_ERROR" | null;
}

interface HistoryResponse {
  monitorId: string;
  count: number;
  checks: CheckRecord[];
}

interface Incident {
  id: string;
  monitorId: string;
  status: "OPEN" | "RESOLVED";
  startedAt: string;
  detectedAt: string;
  resolvedAt: string | null;
  durationMs: number | null;
  failedChecks: number;
}

interface IncidentSummary {
  monitorId: string;
  openIncident: Incident | null;
  incidents: Incident[];
  totalIncidents: number;
  resolvedIncidents: number;
  consecutiveFailures: number;
  pendingFailure: boolean;
}

interface MonitorCardProps {
  monitor: Monitor;
}

const HISTORY_LIMIT = 100;

/**
 * Calculate sample-based statistics from completed observations.
 */
function calculateStats(checks: CheckRecord[]) {
  const successful = checks.filter((check) => check.status === "UP");

  const responseTimes = successful
    .map((check) => check.responseTime)
    .filter(Number.isFinite);

  return {
    total: checks.length,
    successful: successful.length,
    failed: checks.length - successful.length,
    successRate: checks.length
      ? (successful.length / checks.length) * 100
      : null,
    averageLatency: responseTimes.length
      ? Math.round(
          responseTimes.reduce((sum, value) => sum + value, 0) /
            responseTimes.length,
        )
      : null,
  };
}

/**
 * Format a UTC timestamp in the user's local timezone.
 */
function formatTime(timestamp: string): string {
  return new Date(timestamp).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

/**
 * Display observed incident duration.
 *
 * This interval is bounded by recorded observations and
 * should not be interpreted as exact outage duration.
 */
function formatDuration(durationMs: number | null): string {
  if (durationMs === null) return "Ongoing";

  if (durationMs < 60000) {
    return `${Math.round(durationMs / 1000)} sec`;
  }

  return `${Math.round(durationMs / 60000)} min`;
}

/**
 * Interactive monitoring card for one predefined website.
 */
export default function MonitorCard({ monitor }: MonitorCardProps) {
  const [checks, setChecks] = useState<CheckRecord[]>([]);
  const [incidents, setIncidents] = useState<IncidentSummary | null>(null);

  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * Reload both observation history and incident history.
   *
   * Deriving incidents on the backend maintains one consistent
   * state machine rather than duplicating detection in React.
   */
  const loadMonitoringData = useCallback(async () => {
    const id = encodeURIComponent(monitor.id);

    const [historyResponse, incidentResponse] = await Promise.all([
      fetch(`/api/monitors/${id}/history?limit=${HISTORY_LIMIT}`, {
        cache: "no-store",
      }),
      fetch(`/api/monitors/${id}/incidents`, {
        cache: "no-store",
      }),
    ]);

    if (!historyResponse.ok || !incidentResponse.ok) {
      throw new Error("Unable to retrieve monitoring or incident history.");
    }

    const history = (await historyResponse.json()) as HistoryResponse;

    const incidentData = (await incidentResponse.json()) as IncidentSummary;

    if (
      history.monitorId !== monitor.id ||
      !Array.isArray(history.checks) ||
      incidentData.monitorId !== monitor.id ||
      !Array.isArray(incidentData.incidents)
    ) {
      throw new Error("Invalid monitoring API response.");
    }

    setChecks(history.checks);
    setIncidents(incidentData);
    setError(null);
  }, [monitor.id]);

  /**
   * Retrieve previously persisted data without initiating
   * a new outbound health check on page load.
   */
  useEffect(() => {
    let active = true;

    async function initialize() {
      try {
        await loadMonitoringData();
      } catch (cause) {
        if (active) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Unable to load monitoring data.",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void initialize();

    return () => {
      active = false;
    };
  }, [loadMonitoringData]);

  /**
   * Run a real check, persist it through the POST API,
   * and reload the authoritative backend state.
   */
  async function runHealthCheck() {
    if (checking || !monitor.enabled) return;

    setChecking(true);
    setError(null);

    try {
      const response = await fetch("/api/health-check", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          monitorId: monitor.id,
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(12000),
      });

      if (!response.ok) {
        throw new Error(`Health-check API returned HTTP ${response.status}.`);
      }

      const result: {
        monitorId: string;
        status: string;
        recordId: string;
      } = await response.json();

      if (
        result.monitorId !== monitor.id ||
        !["UP", "DOWN"].includes(result.status) ||
        typeof result.recordId !== "string"
      ) {
        throw new Error("Invalid health-check response.");
      }

      await loadMonitoringData();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Health check failed.");
    } finally {
      setChecking(false);
    }
  }

  const latest = checks[0] ?? null;
  const stats = calculateStats(checks);
  const timeline = [...checks].reverse();

  const currentIncident = incidents?.openIncident ?? null;
  const pendingFailure = incidents?.pendingFailure ?? false;

  const statusLabel = !monitor.enabled
    ? "Paused"
    : loading
      ? "Loading"
      : error && !latest
        ? "Status unavailable"
        : latest?.status === "UP"
          ? "Operational"
          : latest?.status === "DOWN"
            ? "Unavailable"
            : "Not checked";

  const statusColor = !monitor.enabled
    ? "bg-zinc-500"
    : latest?.status === "UP"
      ? "bg-emerald-400"
      : latest?.status === "DOWN"
        ? "bg-rose-400"
        : "bg-zinc-500";

  return (
    <article className="overflow-hidden rounded-2xl border border-[#30343a] bg-[#191c21]">
      {/* Primary identity, latest health and manual control. */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#292d34] text-white">
            <Globe2 size={20} strokeWidth={1.8} />
          </div>

          <div className="min-w-0">
            <h2 className="font-semibold text-white">{monitor.name}</h2>

            <a
              href={monitor.url}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex max-w-full items-center gap-1 text-sm text-zinc-400 hover:text-white"
            >
              <span className="truncate">{new URL(monitor.url).hostname}</span>
              <ArrowUpRight size={14} />
            </a>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-2"
          >
            <span className={`h-2 w-2 rounded-full ${statusColor}`} />

            <span className="text-sm font-medium text-zinc-200">
              {statusLabel}
            </span>
          </div>

          <button
            type="button"
            onClick={runHealthCheck}
            disabled={checking || !monitor.enabled}
            className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#434951] bg-[#292e35] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#343941] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw size={15} className={checking ? "animate-spin" : ""} />
            {checking ? "Checking..." : "Check Now"}
          </button>
        </div>
      </div>

      {/* Latest stored HTTP observation. */}
      <div className="flex flex-wrap items-center gap-x-8 gap-y-2 border-y border-[#30343a] bg-[#202329] px-6 py-3 text-sm">
        <span className="text-zinc-400">
          HTTP{" "}
          <strong className="font-medium text-white">
            {latest?.statusCode ?? "—"}
          </strong>
        </span>

        <span className="text-zinc-400">
          Response{" "}
          <strong className="font-medium text-white">
            {latest ? `${latest.responseTime} ms` : "—"}
          </strong>
        </span>

        <span className="inline-flex items-center gap-2 text-zinc-400">
          <Clock3 size={14} />
          {latest ? formatTime(latest.checkedAt) : "No recorded checks"}
        </span>
      </div>

      {/* Real monitoring statistics and observation timeline. */}
      <div className="px-6 py-4">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div>
            <p className="text-xs text-zinc-400">Successful checks</p>
            <p className="mt-1 text-xl font-semibold text-white">
              {stats.successful}/{stats.total}
            </p>
          </div>

          <div>
            <p className="text-xs text-zinc-400">Observed success</p>
            <p className="mt-1 text-xl font-semibold text-white">
              {stats.successRate === null
                ? "—"
                : `${stats.successRate.toFixed(2)}%`}
            </p>
          </div>

          <div>
            <p className="text-xs text-zinc-400">Failed checks</p>
            <p className="mt-1 text-xl font-semibold text-white">
              {stats.failed}
            </p>
          </div>

          <div>
            <p className="text-xs text-zinc-400">Avg. healthy response</p>
            <p className="mt-1 text-xl font-semibold text-white">
              {stats.averageLatency === null
                ? "—"
                : `${stats.averageLatency} ms`}
            </p>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between gap-3">
          <span className="text-xs text-zinc-400">Recorded availability</span>
          <span className="text-xs text-zinc-500">
            {stats.total} observations
          </span>
        </div>

        {timeline.length > 0 ? (
          <div
            role="img"
            aria-label={`Recorded availability for ${monitor.name}`}
            className="mt-2 flex h-8 gap-0.75"
          >
            {timeline.map((check) => (
              <div
                key={check.id}
                title={`${formatTime(check.checkedAt)} — ${check.status}`}
                className={`min-w-0 flex-1 rounded-[3px] ${
                  check.status === "UP" ? "bg-emerald-400" : "bg-rose-400"
                }`}
              />
            ))}
          </div>
        ) : (
          <div className="mt-2 flex h-8 items-center rounded-md bg-[#292d34] px-3 text-xs text-zinc-400">
            {loading ? "Loading observations..." : "No observations recorded"}
          </div>
        )}

        <div className="mt-2 flex justify-between text-xs text-zinc-500">
          <span>Oldest</span>
          <span>Newest</span>
        </div>
      </div>

      {/* Incident lifecycle, reconstructed from real observations. */}
      <div className="border-t border-[#30343a] bg-[#1d2026] px-6 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-white">Incident history</h3>

          <span className="text-xs text-zinc-400">
            {incidents?.totalIncidents ?? 0} confirmed
          </span>
        </div>

        {currentIncident ? (
          <div className="mt-3 flex items-start gap-3 rounded-lg border border-rose-500/20 bg-rose-500/5 px-4 py-3">
            <AlertTriangle
              size={18}
              className="mt-0.5 shrink-0 text-rose-400"
            />

            <div>
              <p className="text-sm font-semibold text-rose-300">
                Active incident
              </p>

              <p className="mt-1 text-xs leading-5 text-zinc-400">
                Confirmed at {formatTime(currentIncident.detectedAt)} ·{" "}
                {currentIncident.failedChecks} failed checks
              </p>
            </div>
          </div>
        ) : pendingFailure ? (
          <div className="mt-3 flex items-start gap-3 rounded-lg border border-amber-500/20 bg-amber-500/5 px-4 py-3">
            <AlertTriangle
              size={18}
              className="mt-0.5 shrink-0 text-amber-400"
            />

            <div>
              <p className="text-sm font-semibold text-amber-300">
                Failure pending confirmation
              </p>

              <p className="mt-1 text-xs text-zinc-400">
                {incidents?.consecutiveFailures ?? 0} of 2 consecutive failures
                recorded
              </p>
            </div>
          </div>
        ) : (
          <div className="mt-3 flex items-center gap-2 text-sm text-zinc-400">
            <CheckCircle2 size={17} className="text-emerald-400" />
            No active incident
          </div>
        )}

        {/* Display the latest three incident transitions only. */}
        {incidents && incidents.incidents.length > 0 && (
          <div className="mt-4 space-y-2">
            {incidents.incidents.slice(0, 3).map((incident) => (
              <div
                key={incident.id}
                className="flex flex-wrap items-center justify-between gap-2 border-t border-[#343941] pt-3"
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      incident.status === "OPEN"
                        ? "bg-rose-400"
                        : "bg-emerald-400"
                    }`}
                  />

                  <span className="text-sm text-zinc-200">
                    {incident.status === "OPEN"
                      ? "Ongoing incident"
                      : "Resolved incident"}
                  </span>
                </div>

                <div className="text-xs text-zinc-400">
                  {incident.status === "OPEN"
                    ? `${incident.failedChecks} failed checks`
                    : `${formatDuration(
                        incident.durationMs,
                      )} observed duration`}
                  {" · "}
                  {formatTime(incident.startedAt)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="border-t border-amber-500/20 bg-amber-500/5 px-6 py-3 text-sm text-amber-300"
        >
          {error}
        </div>
      )}
    </article>
  );
}
