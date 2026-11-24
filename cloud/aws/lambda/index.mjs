/**
 * @file index.mjs
 * @description Scheduled/manual website monitoring Lambda for the AWS lab.
 *
 * EventBridge Scheduler event: { "action": "scheduled" }
 * EC2 manual Invoke event:   { "action": "manual", "monitorId": "3" }
 *
 * This Lambda is intentionally NOT connected to a VPC; it can probe public
 * websites without a NAT gateway. IAM grants only DynamoDB table access and
 * SNS publish to the selected topic. Logs are emitted to CloudWatch.
 *
 * Node.js 22 AWS Lambda runtimes include AWS SDK for JavaScript v3. For
 * portable, reproducible deployment, bundle the handler dependencies when
 * packaging it outside the Lambda console.
 */
import { randomUUID } from "node:crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { SNSClient, PublishCommand } from "@aws-sdk/client-sns";

const dynamodb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const sns = new SNSClient({});
const TARGETS = Object.freeze({
  "3": { name: "AWS Test Server", url: "https://test.jaytillu.space/health" },
  "1": { name: "Portfolio", url: "https://www.jaytillu.com/" },
  "2": { name: "Cloud Toolkit", url: "https://www.thecloudtoolkit.com/" },
});
const THRESHOLD = 2;
const TIMEOUT_MS = 8000;

function settings() {
  const table = process.env.UPTIME_DYNAMODB_TABLE;
  if (!table) throw new Error("UPTIME_DYNAMODB_TABLE must be set");
  return { table, topic: process.env.UPTIME_SNS_TOPIC_ARN || "" };
}

/** Collect one genuine observation; do not treat a failed probe as a Lambda failure. */
async function probe(monitorId, url) {
  const started = performance.now();
  try {
    const response = await fetch(url, {
      redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "User-Agent": "Uptime-AWS-Lab/1.0" },
    });
    await response.body?.cancel();
    return {
      id: randomUUID(), monitorId, status: response.ok ? "UP" : "DOWN",
      statusCode: response.status, responseTime: Math.round(performance.now() - started),
      checkedAt: new Date().toISOString(), errorType: null,
    };
  } catch (error) {
    const errorType = error?.name === "TimeoutError" || error?.name === "AbortError" ? "TIMEOUT" : "NETWORK_ERROR";
    console.warn("Website probe failed", { monitorId, errorType, message: String(error) });
    return {
      id: randomUUID(), monitorId, status: "DOWN", statusCode: null,
      responseTime: Math.round(performance.now() - started),
      checkedAt: new Date().toISOString(), errorType,
    };
  }
}

/**
 * Optimistic state update detects only two notification transitions:
 * OPEN: second consecutive failed observation.
 * RESOLVED: first successful observation after an open incident.
 * The conditional version protects against simultaneous scheduled/manual runs.
 */
async function updateIncidentState(table, record) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const priorResult = await dynamodb.send(new GetCommand({
      TableName: table, Key: { monitorId: record.monitorId, recordKey: "STATE" }, ConsistentRead: true,
    }));
    const prior = priorResult.Item || {};
    const version = Number(prior.version || 0);
    const previousFailures = Number(prior.consecutiveFailures || 0);
    const previousOpen = prior.incidentOpen === true;
    const failed = record.status === "DOWN";
    const failures = failed ? previousFailures + 1 : 0;
    const opening = failed && !previousOpen && failures >= THRESHOLD;
    const recovering = !failed && previousOpen;
    const opened = opening ? true : recovering ? false : previousOpen;
    const startedAt = failed
      ? previousFailures === 0 ? record.checkedAt : prior.firstFailureAt || record.checkedAt
      : null;
    const incidentStart = opening ? startedAt : recovering ? null : prior.incidentStartedAt || null;
    const incidentId = opening ? record.id : recovering ? null : prior.incidentId || null;
    try {
      await dynamodb.send(new UpdateCommand({
        TableName: table,
        Key: { monitorId: record.monitorId, recordKey: "STATE" },
        UpdateExpression: "SET #ver = :next, consecutiveFailures = :failures, incidentOpen = :open, firstFailureAt = :first, incidentStartedAt = :started, incidentId = :incident, lastStatus = :status, lastCheckedAt = :checked",
        ConditionExpression: "attribute_not_exists(#ver) OR #ver = :previous",
        ExpressionAttributeNames: { "#ver": "version" },
        ExpressionAttributeValues: {
          ":next": version + 1, ":previous": version, ":failures": failures,
          ":open": opened, ":first": startedAt, ":started": incidentStart,
          ":incident": incidentId, ":status": record.status, ":checked": record.checkedAt,
        },
      }));
      return opening ? "OPEN" : recovering ? "RESOLVED" : null;
    } catch (error) {
      if (error?.name !== "ConditionalCheckFailedException") throw error;
    }
  }
  throw new Error("Could not update incident state after contention retries");
}

async function notify(topic, monitor, record, transition) {
  if (!topic || !transition) return;
  const subject = `[Uptime Lab] ${monitor.name}: ${transition}`;
  await sns.send(new PublishCommand({
    TopicArn: topic, Subject: subject,
    Message: `${subject}\nWebsite: ${monitor.url}\nObserved at: ${record.checkedAt}\nHTTP status: ${record.statusCode ?? "N/A"}\nResponse: ${record.responseTime} ms\n`,
  }));
}

async function checkOne(monitorId, configuration) {
  const { table, topic } = configuration;
  const monitor = TARGETS[monitorId];
  if (!monitor) throw new Error("Unknown monitor ID");
  const record = await probe(monitorId, monitor.url);
  await dynamodb.send(new PutCommand({
    TableName: table, Item: { ...record, recordKey: `CHECK#${record.checkedAt}#${record.id}` },
    ConditionExpression: "attribute_not_exists(monitorId) AND attribute_not_exists(recordKey)",
  }));
  const transition = await updateIncidentState(table, record);
  // In this learning implementation SNS is best-effort. A delivery failure
  // is visible in CloudWatch but does not roll back a stored observation.
  if (transition) {
    try { await notify(topic, monitor, record, transition); }
    catch (error) { console.error("SNS publish failed", { monitorId, transition, error }); }
  }
  console.info("Monitoring observation", { monitorId, status: record.status, responseTime: record.responseTime, transition });
  return { ...record, recordId: record.id, url: monitor.url, transition };
}

/** EventBridge invokes all monitors; EC2 can invoke a single approved ID. */
export async function handler(event = {}) {
  const configuration = settings();
  if (event.action === "manual" && typeof event.monitorId === "string") {
    return checkOne(event.monitorId, configuration);
  }
  if (event.action === "scheduled") {
    const results = [];
    for (const monitorId of Object.keys(TARGETS)) {
      results.push(await checkOne(monitorId, configuration));
    }
    return { checked: results.length, results };
  }
  throw new Error("Unsupported Lambda event; expected action=scheduled or action=manual");
}
