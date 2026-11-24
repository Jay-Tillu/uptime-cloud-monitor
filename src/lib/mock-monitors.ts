/**
 * @file mock-monitors.ts
 * @description Defines the initial monitoring targets for Uptime.
 *
 * The first target is a dedicated AWS EC2 test server used to
 * simulate outages without disrupting production websites.
 *
 * Monitor IDs remain stable because they are referenced by
 * the health-check API and demonstration history records.
 *
 * Future architecture:
 * Monitor configuration will be owned by the backend rather
 * than maintained independently in multiple source files.
 */

import type { Monitor } from "@/types/monitor";

export const initialMonitors: Monitor[] = [
  {
    id: "3",
    name: "AWS Test Server",
    url: "https://test.jaytillu.space/health",
    status: "UNKNOWN",
    responseTime: null,
    lastCheckedAt: null,
    enabled: true,
  },
  {
    id: "1",
    name: "Portfolio",
    url: "https://www.jaytillu.com/",
    status: "UNKNOWN",
    responseTime: null,
    lastCheckedAt: null,
    enabled: true,
  },
  {
    id: "2",
    name: "Cloud Toolkit",
    url: "https://www.thecloudtoolkit.com/",
    status: "UNKNOWN",
    responseTime: null,
    lastCheckedAt: null,
    enabled: true,
  },
];
