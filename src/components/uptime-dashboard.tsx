
/**
 * @file uptime-dashboard.tsx
 * @description Read-only application shell for Uptime.
 *
 * Responsibilities:
 * - Render the monitoring console layout.
 * - Display approved monitoring targets in configured order.
 * - Delegate HTTP checks and history retrieval to MonitorCard.
 *
 * Architecture:
 * - This module is a Next.js Server Component.
 * - MonitorCard is an interactive Client Component.
 * - No mock observations are passed to the browser.
 *
 * Cloud roadmap:
 * AWS: S3, CloudFront, API Gateway, Lambda and DynamoDB.
 * Azure: Static Web Apps, Azure Functions and Table Storage.
 */

import { Activity, Clock3, ExternalLink } from "lucide-react";

import MonitorCard from "@/components/monitor-card";
import { initialMonitors } from "@/lib/mock-monitors";

/**
 * Renders the minimal monitoring dashboard.
 *
 * Predefined targets keep this cloud learning project focused
 * on availability checks, persistence, alerting and operations.
 */
export default function UptimeDashboard() {
  return (
    <div className="min-h-screen bg-[#0e1014] text-white">
      <header className="border-b border-[#292d33] bg-[#12151a]">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4 sm:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-400 text-[#0e1014]">
              <Activity size={21} strokeWidth={2.3} />
            </div>

            <span className="text-xl font-semibold tracking-tight">
              uptime<span className="text-emerald-400">.</span>
            </span>
          </div>

          <span className="rounded-full border border-[#343941] px-3 py-1.5 text-xs text-zinc-400">
            Local development
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-9 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-emerald-400">
              Monitoring overview
            </p>

            <h1 className="mt-2 text-3xl font-semibold tracking-tight">
              Website monitoring
            </h1>

            <p className="mt-2 text-sm text-zinc-400">
              Real HTTP checks, performance and recorded history.
            </p>
          </div>

          <div className="flex items-center gap-2 text-sm text-zinc-400">
            <Clock3 size={16} />
            Automatic checks: not configured
          </div>
        </div>

        {/* Each monitor loads its own persisted history. */}
        <section
          aria-label="Monitored websites"
          className="mt-7 space-y-4"
        >
          {initialMonitors.map((monitor) => (
            <MonitorCard key={monitor.id} monitor={monitor} />
          ))}
        </section>

        <p className="mt-6 text-xs leading-6 text-zinc-500">
          All displayed health-check results come from real HTTP
          requests stored locally. Scheduled monitoring, incident
          duration reporting and cloud persistence are planned
          for the next development and deployment phases.
        </p>

        <footer className="mt-9 flex flex-wrap items-center justify-between gap-3 border-t border-[#292d33] pt-5 text-xs text-zinc-500">
          <span>
            Uptime — AWS & Azure Cloud Monitoring Project
          </span>

          <a
            href="https://jaytillu.space"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 hover:text-white"
          >
            Portfolio
            <ExternalLink size={14} />
          </a>
        </footer>
      </main>
    </div>
  );
}
