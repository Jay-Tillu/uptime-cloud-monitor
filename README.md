# Uptime — AWS Cloud Engineering Lab

A short-lived learning lab to practice **VPC, public ALB, private EC2, IAM instance profiles, DynamoDB, EventBridge Scheduler, Lambda, SNS and CloudWatch**. The app is intentionally basic; the main deliverable is hands-on AWS operations and incident testing.

## Architecture

`Internet -> HTTPS ALB -> private EC2 Next.js -> DynamoDB` (via gateway VPC endpoint)

`EventBridge Scheduler -> Lambda (outside VPC) -> monitored websites -> DynamoDB + SNS`

`Private EC2 -> Lambda Invoke` (through Lambda interface VPC endpoint) for optional manual checks.

See **[AWS implementation guide](cloud/aws/docs/AWS-IMPLEMENTATION.md)** for all resource names, IAM, networking, and acceptance tests.

## Files

- `src/components/`: existing dashboard and monitoring cards (preserved).
- `src/app/api/`: Next.js history, incidents and manual check endpoints.
- `src/lib/check-store.ts`: local JSON in development; DynamoDB in production.
- `cloud/aws/lambda/index.mjs`: scheduled probes, state transitions and SNS notifications.
- `cloud/aws/scripts/package-lambda.sh`: creates a Lambda deployment ZIP using esbuild.
- `cloud/aws/deploy/uptime.service`: example systemd unit for private EC2.
- `tests/`: incident state machine unit tests.

## Local smoke test (one time only)

```bash
npm install
npm run build
npx vitest run
```

For local UI preview only, `npm run dev` uses the existing `.local-data` format if present. The ZIP excludes local observations, node_modules, generated builds and secrets.

**Important:** The uploaded project did not include the newly required AWS SDK packages. Because registry access was unavailable in the packaging environment, a new `package-lock.json` must be generated with `npm install` before using `npm ci`. This package has not undergone a full dependency-installed Next.js build in the packaging environment.

## Cloud deployment

Provisioning is **not automatic**. AWS resources should be created later in the console with the implementation guide. Manual checks are disabled by default on public production deployments to prevent abuse; scheduled checks continue independently.
