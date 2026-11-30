
# Uptime — AWS Cloud Monitoring Project

Uptime is a website availability monitoring application that I built and deployed on AWS as a hands-on cloud engineering project.

The goal was to understand how different AWS services work together in a real application — from hosting and networking to background processing, monitoring, security, and troubleshooting.

Rather than working with individual AWS services in isolation, I wanted to build something functional, deploy it, test it, and manage its infrastructure through the complete lifecycle.

## Application Preview

> Additional application screenshots and AWS configuration evidence are available in [docs/screenshots/](docs/screenshots/).

## Architecture




```mermaid
flowchart TD
    A["User Adds Website URL"] --> B["Website Added to Monitoring"]

    B --> C["Automatic or Manual Health Check"]

    C --> D["Check Website Availability"]

    D --> E{"Website Status?"}

    E -->|"Online"| F["Record Successful Check"]
    E -->|"Offline"| G["Record Failed Check"]

    F --> H["Update Dashboard & History"]
    G --> H

    G -->|"New Downtime Incident"| I["Send Downtime Alert"]

    H --> J["Continue Monitoring"]
    J --> C

    F -.->|"Recovery After Downtime"| K["Send Recovery Alert"]
```


*The Next.js application runs on EC2, while scheduled website checks are handled by Lambda. DynamoDB stores monitoring data, SNS handles notifications, and CloudWatch provides operational visibility.*

### AWS Architecture Screenshot

![AWS Architecture](docs/architecture/uptime-cloud-monitor-aws-architecture.png)

*Architecture overview of the AWS services used in this project.*

## Technology Stack

| Component | Technology |
|---|---|
| Frontend | Next.js, TypeScript, Tailwind CSS |
| Application Hosting | Amazon EC2, PM2 |
| Website Health Checks | AWS Lambda |
| Scheduled Execution | Amazon EventBridge |
| Database | Amazon DynamoDB |
| Notifications | Amazon SNS |
| Logs & Monitoring | Amazon CloudWatch |
| Security | IAM Roles, Security Groups |
| Domain | Custom Domain / DNS |

## What I Implemented

### Application Hosting

Deployed the Next.js application on an EC2 instance and managed the application process using PM2. Worked with instance configuration, networking, security groups, and application accessibility.

### Serverless Monitoring

Used AWS Lambda to perform scheduled website availability checks. This separated monitoring operations from the frontend server, similar to how background workloads are handled in real applications.

### Database & Notifications

Integrated DynamoDB to store monitoring information and Amazon SNS for alert notifications, allowing monitoring results to be processed and retained independently of the application interface.

### Security & Access Management

Configured IAM Roles and service permissions, keeping application access separate from infrastructure permissions. Worked with Security Groups and AWS networking to control connectivity.

### Logging & Troubleshooting

Used CloudWatch logs and AWS service-level troubleshooting to investigate application and infrastructure issues, including Lambda execution, permissions, and service integration.

### Cost Management & Cleanup

Reviewed the resources and costs involved in running the application. After completing deployment and validation, I cleaned up the AWS infrastructure to avoid unnecessary ongoing charges.

## What I Learned

This project helped me understand several things that are easy to miss when learning AWS services individually:

- How a frontend application interacts with serverless backend components.
- How IAM permissions affect communication between AWS services.
- How networking and application configuration influence accessibility.
- How to investigate failures using logs rather than relying only on service status.
- How infrastructure cost, security, and operational maintenance influence architecture decisions.

The setup was intentionally small, but it covered important parts of a real cloud application lifecycle: **deployment, integration, security, monitoring, troubleshooting, and cleanup.**

## Project Documentation

| Document | Description |
|---|---|
| [Deployment](docs/deployment.md) | AWS infrastructure setup, application deployment, and service configuration |
| [Troubleshooting](docs/troubleshooting.md) | Issues encountered, investigation, root causes, and fixes |
| [Cost & Cleanup](docs/cost-and-cleanup.md) | AWS resource costs, usage considerations, and infrastructure cleanup |
| [Screenshots](docs/screenshots/) | Application screenshots and AWS configuration evidence |

## Project Status

**Completed — Infrastructure Cleaned Up**

The application was deployed and tested on AWS as part of this project. The cloud resources were subsequently removed after validation to prevent ongoing charges.

The repository retains the application source code and supporting documentation as evidence of the implementation.
