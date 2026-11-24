export type MonitorStatus = "UP" | "DOWN" | "UNKNOWN";

export interface Monitor {
  id: string;
  name: string;
  url: string;
  status: MonitorStatus;
  responseTime: number | null;
  lastCheckedAt: string | null;
  enabled: boolean;
}
