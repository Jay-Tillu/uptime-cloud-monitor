/**
 * @file check-store.ts
 * @description Single storage API for the local lab and the deployed EC2 app.
 *
 * Local development uses the existing JSON history. The production EC2
 * server queries DynamoDB using its instance-profile credentials.
 * No access keys are embedded in application source or environment files.
 */
import "server-only";

import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";

export type CheckStatus = "UP" | "DOWN";
export type CheckErrorType = "TIMEOUT" | "NETWORK_ERROR" | null;
export interface CheckRecord {
  id: string;
  monitorId: string;
  status: CheckStatus;
  statusCode: number | null;
  responseTime: number;
  checkedAt: string;
  errorType: CheckErrorType;
}
export type NewCheckRecord = Omit<CheckRecord, "id">;

const FILE = path.join(process.cwd(), ".local-data", "uptime-checks.json");
const documentClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));
let localWriteQueue: Promise<void> = Promise.resolve();

function mode(): "local" | "dynamodb" {
  const configured = process.env.UPTIME_STORAGE_BACKEND;
  const selected = configured ?? (process.env.NODE_ENV === "development" ? "local" : "dynamodb");
  if (selected !== "local" && selected !== "dynamodb") throw new Error("Invalid UPTIME_STORAGE_BACKEND");
  if (selected === "local" && process.env.NODE_ENV !== "development") {
    throw new Error("Local JSON storage is disabled outside development");
  }
  return selected;
}

function table(): string {
  const name = process.env.UPTIME_DYNAMODB_TABLE;
  if (!name) throw new Error("UPTIME_DYNAMODB_TABLE must be configured");
  return name;
}

async function readLocal(): Promise<CheckRecord[]> {
  try {
    const parsed: unknown = JSON.parse(await readFile(FILE, "utf8"));
    if (!Array.isArray(parsed)) throw new Error("Invalid local history structure");
    return parsed as CheckRecord[];
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return [];
    throw error;
  }
}

/** Persist after a successful probe; the returned record is authoritative. */
export async function saveCheck(input: NewCheckRecord): Promise<CheckRecord> {
  const record: CheckRecord = { ...input, id: randomUUID() };
  if (mode() === "dynamodb") {
    await documentClient.send(new PutCommand({
      TableName: table(),
      Item: { ...record, recordKey: `CHECK#${record.checkedAt}#${record.id}` },
      ConditionExpression: "attribute_not_exists(monitorId) AND attribute_not_exists(recordKey)",
    }));
    return record;
  }
  const operation = localWriteQueue.then(async () => {
    const history = await readLocal();
    history.push(record);
    const ids = [...new Set(history.map(item => item.monitorId))];
    const retained = ids.flatMap(id => history.filter(item => item.monitorId === id).slice(-1000));
    await mkdir(path.dirname(FILE), { recursive: true });
    const tempFile = `${FILE}.${record.id}.tmp`;
    await writeFile(tempFile, JSON.stringify(retained, null, 2), { mode: 0o600 });
    await rename(tempFile, FILE);
  });
  localWriteQueue = operation.then(() => undefined, () => undefined);
  await operation;
  return record;
}

/** Query a monitor partition, newest first; never scan unrelated targets. */
export async function getCheckHistory(monitorId: string, limit = 100): Promise<CheckRecord[]> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new Error("Invalid history limit");
  if (mode() === "local") {
    await localWriteQueue;
    return (await readLocal())
      .filter(record => record.monitorId === monitorId)
      .sort((a, b) => Date.parse(b.checkedAt) - Date.parse(a.checkedAt) || b.id.localeCompare(a.id))
      .slice(0, limit);
  }
  const records = await documentClient.send(new QueryCommand({
    TableName: table(),
    KeyConditionExpression: "monitorId = :id AND begins_with(recordKey, :prefix)",
    ExpressionAttributeValues: { ":id": monitorId, ":prefix": "CHECK#" },
    ScanIndexForward: false,
    Limit: limit,
  }));
  return (records.Items ?? []).map(item => ({
    id: String(item.id),
    monitorId: String(item.monitorId),
    status: item.status as CheckStatus,
    statusCode: typeof item.statusCode === "number" ? item.statusCode : null,
    responseTime: Number(item.responseTime),
    checkedAt: String(item.checkedAt),
    errorType: (item.errorType ?? null) as CheckErrorType,
  }));
}
