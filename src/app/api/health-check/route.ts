/**
 * @file route.ts
 * @description Same-origin manual-check API for local development and EC2.
 *
 * On EC2, the private web server invokes the monitoring Lambda through a
 * Lambda interface VPC endpoint. Lambda, outside the VPC, performs public
 * website probes and writes DynamoDB; EC2 does not need NAT for probes.
 */
import { NextRequest, NextResponse } from "next/server";
import { LambdaClient, InvokeCommand } from "@aws-sdk/client-lambda";
import { initialMonitors } from "@/lib/mock-monitors";
import { probeWebsite } from "@/lib/health-check-service";
import { saveCheck } from "@/lib/check-store";

const lambda = new LambdaClient({});
const approved = new Map(
  initialMonitors.filter((m) => m.enabled).map((m) => [m.id, m.url]),
);

export async function POST(request: NextRequest) {
  if (
    process.env.NODE_ENV === "production" &&
    process.env.UPTIME_ENABLE_PUBLIC_MANUAL_CHECKS !== "true"
  ) {
    return NextResponse.json(
      { error: "Manual checks are disabled in this environment" },
      { status: 403 },
    );
  }
  if (
    !(request.headers.get("content-type") ?? "")
      .toLowerCase()
      .includes("application/json")
  ) {
    return NextResponse.json(
      { error: "Expected application/json" },
      { status: 415 },
    );
  }
  let body: unknown;
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 1024)
      return NextResponse.json({ error: "Request too large" }, { status: 413 });
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (
    !body ||
    typeof body !== "object" ||
    !("monitorId" in body) ||
    typeof body.monitorId !== "string"
  ) {
    return NextResponse.json({ error: "Invalid monitor ID" }, { status: 400 });
  }
  const monitorId = body.monitorId;
  const url = approved.get(monitorId);
  if (!url)
    return NextResponse.json(
      { error: "Unknown or unauthorized monitor" },
      { status: 400 },
    );

  try {
    if (process.env.NODE_ENV === "development") {
      const observation = await probeWebsite(monitorId, url);
      const saved = await saveCheck(observation);
      return NextResponse.json(
        { ...saved, recordId: saved.id, url },
        { status: 201, headers: { "Cache-Control": "no-store" } },
      );
    }
    const functionName = process.env.UPTIME_MONITOR_LAMBDA_NAME;
    if (!functionName)
      throw new Error("UPTIME_MONITOR_LAMBDA_NAME is required");
    const result = await lambda.send(
      new InvokeCommand({
        FunctionName: functionName,
        InvocationType: "RequestResponse",
        Payload: new TextEncoder().encode(
          JSON.stringify({ action: "manual", monitorId }),
        ),
      }),
    );
    if (result.FunctionError || !result.Payload)
      throw new Error("Monitoring Lambda invocation failed");
    const data: unknown = JSON.parse(new TextDecoder().decode(result.Payload));
    if (
      !data ||
      typeof data !== "object" ||
      !("recordId" in data) ||
      !("monitorId" in data) ||
      data.monitorId !== monitorId
    ) {
      throw new Error("Invalid monitoring Lambda response");
    }
    return NextResponse.json(data, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Monitoring request failed", error);
    return NextResponse.json(
      { error: "Monitoring operation failed" },
      { status: 500 },
    );
  }
}
