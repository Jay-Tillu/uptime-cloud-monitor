
# Deployment Guide

This document covers how I deployed Uptime Cloud Monitor on AWS, including the infrastructure setup, application deployment, serverless integration, and issues encountered during the process.

The infrastructure was configured primarily through the AWS Management Console, with AWS CLI and Systems Manager used for deployment and server administration.

## 1. AWS Environment

I deployed the project in **us-east-1 (N. Virginia)**.

| Component | Configuration |
|---|---|
| Region | us-east-1 |
| VPC | uptime-vpc |
| VPC CIDR | `10.60.0.0/16` |
| Public Subnets 1 | `10.60.1.0/24` |
| Public Subnets 2 | `10.60.2.0/24` |
| Private Application Subnet | `10.60.11.0/24` |
| Application Instance | Ubuntu EC2 |
| Application Runtime | Node.js 22 | 
| Process Manager | PM2 |
| Application Port | 3000 |
| Load Balancer | Application Load Balancer |
| Database | Amazon DynamoDB |
| Monitoring Monitoring Function | AWS Lambda |
| Domain | uptime.jaytillu.space |

The application server was placed in a private subnet, while the ALB was deployed across two public subnets.

## 2. VPC and Network Configuration

I created a custom VPC instead of using the default VPC.

The network included an Internet Gateway for public connectivity, a NAT Gateway for outbound access from the private subnet, and separate route tables for public and private traffic.

The application EC2 instance was launched without a public IP address. Incoming traffic reaches it through the ALB, with security groups allowing traffic only on the required application port.

I used **AWS SSM** for server access, so opening SSH port 22 was not necessary.

## 3. EC2 Application Deployment

I deployed the Next.js application on an Ubuntu EC2 instance in the private subnet.

The source code was cloned from a private GitHub repository using a read-only deploy key. After installing Node.js 22 and the project dependencies, I created a production build.

```bash
npm ci
npm run build
```

I used PM2 to manage the application process and configured it to restart automatically after an instance reboot.

```bash
pm2 start npm --name uptime-app -- start
pm2 save
pm2 startup
```

The application was running on port `3000`, which I verified locally using `curl`.

During deployment, the initial production build failed with exit code 137 due to insufficient memory. I added swap space and expanded the root EBS volume from 8 GiB to 16 GiB to complete the build.

## 4. Load Balancer, DNS, and HTTPS

I configured an internet-facing Application Load Balancer named `uptime-alb`.

The ALB redirects HTTP traffic to HTTPS and forwards requests for `uptime.jaytillu.space` to the private EC2 instance on port 3000.

I requested an ACM certificate, completed DNS validation, and attached it to the HTTPS listener.

For DNS, I used a Route 53 Alias A record pointing the application subdomain to the ALB.

One issue during setup was an unhealthy target group caused by registering the instance on port 80 instead of 3000. Correcting the target port resolved the health-check failure.

## 5. DynamoDB and Lambda Integration

I created a DynamoDB table named `uptime-checks` with the following keys:

- **Partition key:** `monitorId` (String)
- **Sort key:** `recordKey` (String)
- **Capacity mode:** On-demand

The table stores current monitoring status, response times, and historical check records.

For website monitoring, I deployed the `uptime-checker` Lambda function using Node.js 22, 256 MB memory, and a 30-second timeout.

The function supports scheduled checks and manual checks triggered from the dashboard. It writes results to DynamoDB and integrates with SNS for incident notifications.

I packaged the Lambda code using esbuild and deployed it through the AWS CLI.

The initial deployment failed because the ESM bundle attempted to use a dynamic `require()` for a Node.js module. I fixed the packaging configuration and successfully tested the function using:

```json
{
  "action": "scheduled"
}
```

I also configured IAM permissions for DynamoDB access, SNS publishing, CloudWatch logging, and Lambda invocation from the application EC2 role.

## 6. Notifications and Monitoring

I created an Amazon SNS topic named `uptime-alerts` and confirmed an email subscription.

The Lambda function was configured to publish incident and recovery notifications through this topic.

For monitoring and troubleshooting, I used:

- **CloudWatch Logs:** Lambda execution details, errors, duration, and memory usage.
- **CloudWatch Metrics:** Lambda invocation count, execution duration, and errors.
- **PM2:** Application process status and runtime logs.

Manual health checks from the dashboard were successfully tested after updating the EC2 IAM role with `lambda:InvokeFunction` permission.

## 7. Test Server

I deployed a separate public EC2 instance running Nginx to provide a health-check endpoint:

`https://test.jaytillu.space/health`

The endpoint returns HTTP 200 with a JSON response when Nginx is running.

I configured a Route 53 A record and installed a Let's Encrypt certificate using Certbot.

The initial User Data setup failed, so I installed Nginx directly. HTTPS connectivity also required an additional security group rule for port 443.

This server provides a controlled endpoint for testing website availability independently of the main application.

## 8. Deployment Challenges

The most useful part of this lab was troubleshooting issues across different AWS services.

| Issue | What I changed |
|---|---|
| Next.js build terminated with exit 137 | Added swap and expanded EBS storage |
| ALB target group unhealthy | Corrected target registration to port 3000 |
| Lambda ESM compatibility error | Updated esbuild packaging |
| Lambda rejected an empty test event | Used the required `scheduled` action |
| Manual checks returned AccessDenied | Updated EC2 IAM permissions |
| Domain returned NXDOMAIN locally | Verified public DNS and cleared local DNS cache |
| Test server HTTPS timed out | Allowed inbound TCP 443 |
| EC2 User Data execution failed | Completed Nginx setup manually |

## 9. Final Result

The monitoring dashboard was successfully deployed at **https://uptime.jaytillu.space**, with a private EC2 application server behind an HTTPS-enabled ALB.

Lambda health checks were working, monitoring results were stored in DynamoDB, and manual checks were available from the dashboard. SNS notification integration and CloudWatch monitoring were also configured.

This project gave me practical experience with **AWS networking, private EC2 deployments, IAM troubleshooting, load balancing, serverless integration, DNS, TLS certificates, and operational monitoring**.

Deployment evidence is available in the [screenshots](screenshots/) directory.
