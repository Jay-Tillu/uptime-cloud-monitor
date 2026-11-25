# AWS Deployment – Troubleshooting Notes

During the deployment of Uptime Cloud Monitor, I ran into a few issues involving EC2, networking, IAM, Lambda, and DNS. Most were configuration problems rather than application bugs.

This document covers the main issues, how I identified them, and what I changed to resolve them.

## 1. EC2 – Next.js Build Failed (Exit Code 137)

**Issue:** The production build was terminated while running `npm run build`.

```text
Killed
Exit code: 137
```

**Root Cause:** The initial `t3.micro` instance had limited available memory. The Next.js production build exceeded that limit and was killed by the operating system.

**Fix:** Added a 2 GB swap file and increased the root EBS volume from 8 GiB to 16 GiB. I then extended the partition and filesystem.

The build completed successfully without upgrading the instance type.

**What I learned:** Before increasing instance size, check memory usage, disk space, and whether the workload has temporary resource requirements. Swap helped during the build, although it is not a replacement for sufficient RAM in a production environment.

## 2. ALB – Target Group Unhealthy

**Issue:** The Application Load Balancer could not reach the application instance.

**Root Cause:** The EC2 target was initially registered on port `80`, while Next.js was listening on port `3000`.

**Fix:** Updated the target registration to use port `3000` and verified the application locally.

```bash
curl -I http://127.0.0.1:3000
```

The target group became healthy after the port was corrected.

**What I learned:** ALB health checks depend on the target port, application listener, security group rules, and health-check response. These should be checked together.

## 3. Lambda – ESM Module Compatibility Error

**Issue:** The initial Lambda deployment failed with:

```text
Dynamic require of "node:https" is not supported
```

**Root Cause:** The esbuild output bundled CommonJS dependencies into an ESM module, causing an unsupported dynamic `require()` call at runtime.

**Fix:** Updated the esbuild configuration to externalize packages.

```bash
./node_modules/.bin/esbuild cloud/aws/lambda/index.mjs \
  --bundle \
  --platform=node \
  --target=node22 \
  --format=esm \
  --packages=external \
  --outfile=cloud/aws/lambda/dist/index.mjs
```

I repackaged the Lambda ZIP file and deployed it again.

The function executed successfully after the change.

**What I learned:** Lambda packaging needs to match the runtime's module system. Bundling dependencies without considering ESM and CommonJS compatibility can cause runtime failures.

## 4. Lambda – Unsupported Test Event

**Issue:** The function returned:

```text
Unsupported Lambda event; expected action=scheduled or action=manual
```

**Root Cause:** I initially tested the function using an empty JSON event (`{}`). The Lambda handler required an action field.

**Fix:** Used the expected event format:

```json
{
  "action": "scheduled"
}
```

The function then executed the monitoring checks and wrote results to DynamoDB.

**What I learned:** Lambda test events must match the event structure expected by the handler. A successful deployment does not automatically mean the function will accept every event payload.

## 5. IAM – Manual Health Checks Failed

**Issue:** The dashboard's **Check Now** action failed because the EC2 instance role was not authorized to invoke the Lambda function.

**Root Cause:** The application used an IAM role with DynamoDB access, but it did not initially have `lambda:InvokeFunction` permission.

**Fix:** Updated the instance role's IAM policy to allow invocation of the `uptime-checker` function.

I also enabled public manual checks in the application's production configuration and restarted the PM2 process.

Manual checks worked after these changes.

**What I learned:** Permissions must be configured for the service making the request. Lambda's execution role and the EC2 application's invocation permissions serve different purposes.

## 6. DNS – Domain Returned NXDOMAIN

**Issue:** The monitoring dashboard initially failed to open in the browser with:

```text
DNS_PROBE_FINISHED_NXDOMAIN
```

**Investigation:** I verified the Route 53 record using Google's public DNS resolver.

```bash
dig @8.8.8.8 uptime.jaytillu.space +short
```

Public DNS returned the ALB's IP addresses, indicating that the record was available externally.

**Fix:** Investigated the local DNS resolver and cleared the local DNS cache.

**What I learned:** A DNS error in the browser does not always mean the Route 53 record is missing. Checking an independent resolver helps distinguish DNS configuration problems from local caching issues.

## 7. EC2 User Data – Nginx Installation Failed

**Issue:** The test EC2 instance launched, but Nginx was not installed.

```text
Unit nginx.service could not be found.
```

I checked cloud-init:

```bash
sudo cloud-init status --long
```

The result showed a `scripts_user` failure.

**Root Cause:** The User Data script failed during execution. The exact failing command was not confirmed.

**Fix:** Installed Nginx manually, configured the `/health` endpoint, and enabled the service.

```bash
sudo apt-get update
sudo apt-get install -y nginx
sudo systemctl enable --now nginx
```

The endpoint returned HTTP 200 after configuration.

**What I learned:** EC2 User Data does not guarantee that every startup command completes successfully. Cloud-init status and logs are useful for checking bootstrap failures.

## 8. HTTPS – Test Server Connection Timed Out

**Issue:** After installing the Let's Encrypt certificate, the HTTPS endpoint was still unreachable.

```text
Failed to connect to test.jaytillu.space port 443
Timeout was reached
```

**Investigation:** DNS resolved to the correct EC2 public IP, and Certbot had successfully deployed the certificate.

**Root Cause:** The security group did not allow inbound TCP port `443`.

**Fix:** Added an HTTPS inbound rule to the test EC2 security group.

After updating the rule, the endpoint was accessible over HTTPS:

```bash
curl -i https://test.jaytillu.space/health
```

**What I learned:** A valid SSL certificate does not guarantee HTTPS connectivity. DNS resolution, network rules, service listeners, and TLS configuration must all work together.

## 9. PM2 – Application Port Conflict

**Issue:** An additional PM2 process failed with an `EADDRINUSE` error because port `3000` was already occupied.

**Root Cause:** An existing application process was already listening on the same port.

**Fix:** Removed the duplicate PM2 process and kept the working `uptime-app` instance.

I verified the process and listening port using:

```bash
pm2 status
sudo ss -lntp | grep :3000
```

**What I learned:** Process managers can preserve application processes between sessions and restarts. Before launching another instance, check existing processes and occupied ports.

## 10. Final Notes

The most common issues during this deployment came from configuration mismatches: incorrect ports, missing IAM actions, Lambda packaging compatibility, and network access rules.

I used CloudWatch logs, Linux service commands, `curl`, `dig`, PM2, and AWS Console resource status to narrow down the problems.

This project was useful for practicing troubleshooting across multiple layers of AWS infrastructure rather than focusing only on application-level errors.
