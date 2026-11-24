# Uptime AWS Lab — console-first infrastructure blueprint

**Status:** Code prepared. No AWS infrastructure provisioned by this package.

## Target architecture

```
User -> DNS uptime.jaytillu.space -> Public ALB (HTTPS:443 / ACM)
     -> target group HTTP:3000 -> private EC2 (Next.js, systemd)
           | GET history / incidents -> DynamoDB gateway VPC endpoint
           | manual POST check -> Lambda Invoke interface VPC endpoint

EventBridge Scheduler (1-minute during lab) -> Lambda OUTSIDE VPC
    -> public websites -> DynamoDB -> SNS (only OPEN / RESOLVED events)

CloudWatch Logs: Next.js host/systemd and Lambda execution
Test target: test.jaytillu.space -> separately provisioned EC2 + Nginx
```

**NAT:** Not part of this code deliverable. A truly isolated private EC2 cannot download npm packages from the internet. Later choose a controlled deployment path (prebaked AMI, S3 artifact staging via gateway endpoint plus SSM VPC endpoints, or other explicitly approved egress). Do not assume private EC2 can access npm or public websites. The monitoring Lambda handles public probes from outside the VPC.

## Resource names and exact contracts

| Component | Proposed name / setting |
| --- | --- |
| AWS Region | `us-east-1` (change consistently if needed) |
| VPC | Dedicated lab VPC, public subnets in two AZs, private app subnet |
| Public ALB | `uptime-alb`, HTTPS 443 with ACM certificate |
| Target group | `uptime-app-tg`, HTTP port 3000; health check `/` |
| Private EC2 | `uptime-app`, instance profile attached, **no inbound SSH/22** |
| Security group | ALB allows internet 443; app allows 3000 **only from ALB SG** |
| DynamoDB | `uptime-checks`, partition key `monitorId` String, sort key `recordKey` String, on-demand capacity |
| DynamoDB access | Gateway VPC endpoint associated with private app subnet route table |
| Lambda | `uptime-checker`, Node.js 22, handler `index.handler`, **do not attach VPC** |
| Lambda interface endpoint | `com.amazonaws.us-east-1.lambda` with private DNS; endpoint SG allows HTTPS from EC2 SG |
| SNS | Standard topic `uptime-alerts` and confirmed email subscription |
| EventBridge Scheduler | `uptime-every-minute`, payload `{"action":"scheduled"}`, Lambda target |
| CloudWatch | Lambda default log group; retention set explicitly |
| EC2 app domain | `uptime.jaytillu.space` points to ALB |
| Test domain | `test.jaytillu.space` points to separate test EC2 public address |

### IAM permissions

**EC2 instance profile:** `dynamodb:Query` only on the `uptime-checks` table, and `lambda:InvokeFunction` only on `uptime-checker`. SSM permissions/endpoint requirements are separate and will be covered during infrastructure setup. No DynamoDB writes are needed from the EC2 frontend in production.

**Lambda execution role:** `dynamodb:GetItem`, `dynamodb:PutItem`, and `dynamodb:UpdateItem` only on the `uptime-checks` table; `sns:Publish` only on the alert topic; `AWSLambdaBasicExecutionRole` for CloudWatch Logs. Allow `scheduler.amazonaws.com` to invoke the function using the scheduler execution role. Reserved concurrency **1** simplifies lab transition processing and limits burst costs.

### Environment variables

**On private EC2** (`/etc/uptime/uptime.env`):

```ini
UPTIME_STORAGE_BACKEND=dynamodb
UPTIME_DYNAMODB_TABLE=uptime-checks
UPTIME_MONITOR_LAMBDA_NAME=uptime-checker
AWS_REGION=us-east-1
UPTIME_ENABLE_PUBLIC_MANUAL_CHECKS=false
```

**On Lambda:**

```ini
UPTIME_DYNAMODB_TABLE=uptime-checks
UPTIME_SNS_TOPIC_ARN=arn:aws:sns:us-east-1:ACCOUNT_ID:uptime-alerts
```

Do not set AWS access key IDs/secrets. AWS SDKs use instance and Lambda role credentials.

### Manual Check Now safety

In EC2 production, manual checks are **disabled by default** (`403`) to prevent anonymous visitors repeatedly invoking Lambda. For a short demonstration, enable the flag **only after** limiting `/api/health-check` to your test public IP via ALB/WAF or another access control; then disable it again. Automated EventBridge checks still work with the button disabled.

### DynamoDB item shapes

```
monitorId=3 ; recordKey=CHECK#2026-11-23T15:00:00.000Z#uuid
  id, monitorId, status, statusCode, responseTime, checkedAt, errorType
monitorId=3 ; recordKey=STATE
  version, consecutiveFailures, incidentOpen, incidentStartedAt, incidentId, ...
```

The EC2 read API queries `begins_with(recordKey,"CHECK#")`, ensuring the `STATE` item does not enter the history calculations. Existing local JSON records **are not migrated**, so the initial AWS dashboard correctly starts empty.

### Deployment artifacts

1. On a machine with dependencies installed: `npm install` (a new package-lock is generated), `npm run build`.
2. Lambda bundling: `bash cloud/aws/scripts/package-lambda.sh`, then upload `uptime-lambda.zip` to Lambda; handler is `index.handler`.
3. EC2: deploy this source with installed production dependencies and built `.next` files to `/opt/uptime`; configure systemd from `cloud/aws/deploy/uptime.service` after checking npm path and service user.
4. Configure ALB target health, ACM HTTPS and DNS. Do the public test EC2 **after** Uptime app deployment.
5. Confirm SNS subscription, scheduler role, EC2 and Lambda IAM permissions, DynamoDB routing and endpoint connectivity.

## End-to-end acceptance checks (on AWS only)

1. `https://uptime.jaytillu.space` loads through ALB and shows the three monitors.
2. EventBridge triggers Lambda; CloudWatch shows a result per website.
3. DynamoDB contains `CHECK#...` observations; page refresh shows the saved history.
4. With a controlled `test.jaytillu.space` target: first DOWN is pending; second DOWN opens one incident and sends one SNS alert.
5. Further DOWN checks do not create duplicate incidents or repeated alerts.
6. Recovery after restarting Nginx is recorded as RESOLVED; SNS sends recovery alert.
7. Temporarily enable and IP-restrict manual check; verify Lambda invocation through VPC endpoint.
8. Capture screenshots and logs; disable scheduler, then tear down billable resources and verify deletion.

## Known learning-scope limitations

- This is a **short, disposable lab**, not an SLA monitoring service.
- UI history shows the newest 100 observations, incident API reconstructs from 1,000; long retention and exact outage duration are not supported.
- Lambda stores transition state with optimistic concurrency. SNS is best-effort (not a transactional outbox); publish failure is logged and is not retried independently.
- A failed website check returning 503 vs a network exception is differentiated by `statusCode` and `errorType`.
- Scheduler checks all three targets, so one invocation may last up to roughly 24 seconds; set Lambda timeout accordingly (e.g. 40 seconds), memory 256 MB for the lab.
- The separate public EC2 Hello World test server is deliberately **not deployed** in this package.
