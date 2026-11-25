
# AWS Cost Optimization and Resource Cleanup

Uptime Cloud Monitor was deployed in AWS us-east-1 as a hands-on cloud engineering project. Along with deploying the infrastructure, I wanted to understand how AWS pricing works and how different architecture decisions affect the overall cost.

Since this was a short-term lab, I focused on keeping the environment small, avoiding unnecessary resources, and removing the infrastructure after testing.

## 1. AWS Cost Breakdown

Most of the application workload was lightweight. However, I had to account for both usage-based charges and resources billed for the time they remained provisioned.

| AWS Service | Usage in This Project | Pricing Consideration |
|---|---|---|
| EC2 | Application and Nginx test servers | Instance running hours |
| EBS | Root volumes for EC2 instances | Provisioned storage |
| ALB | HTTPS traffic to the private application | Hourly charge and LCU usage |
| NAT Gateway | Outbound access from private EC2 | Hourly charge and data processing |
| Public IPv4 | Internet-facing resources | Address-hour charges |
| Lambda | Website availability checks | Requests and execution duration |
| DynamoDB | Monitoring results and history | Read/write requests and storage |
| SNS | Email alert integration | Publish and delivery requests |
| CloudWatch | Lambda logs and metrics | Log ingestion and storage |
| Route 53 | DNS records | Hosted zone and DNS queries |
| ACM | HTTPS certificate | No additional charge for standard public certificates |

The main cost drivers were the **NAT Gateway, Application Load Balancer, EC2 instances, and public IPv4 addresses**.

For example, a NAT Gateway in us-east-1 has a reference price of approximately $0.045/hour, excluding data processing. Even with minimal application traffic, that hourly charge continues while the gateway exists.

This helped me understand why infrastructure costs should be evaluated separately from application traffic.

## 2. Cost Optimization Decisions

### Right-Sizing EC2

I started with a small EC2 instance rather than provisioning a larger instance from the beginning.

During deployment, the Next.js production build ran out of memory. Instead of immediately upgrading the instance, I added swap space and expanded the EBS root volume from 8 GiB to 16 GiB.

This allowed me to complete the deployment without increasing the instance's compute capacity.

For a production environment, I would compare the operational impact of swap against moving to a memory-appropriate instance.

### DynamoDB On-Demand Capacity

I selected **DynamoDB on-demand capacity** because the monitoring workload was small and the request volume was not predictable during testing.

This avoided provisioning a fixed amount of read and write capacity for a database with very little activity.

For a steady, higher-volume workload, I would compare on-demand and provisioned capacity pricing before deciding.

### Serverless Health Checks

Instead of running a separate EC2 instance continuously for monitoring jobs, I used AWS Lambda.

Lambda executes health checks when invoked, so the monitoring workload is billed based on requests and execution duration rather than requiring another always-running application server.

I also kept the function configuration small, using 256 MB of memory and a 30-second timeout.

These settings were sufficient for the successful test executions, although a production configuration would need to be evaluated against actual performance metrics.

### Reusing Existing Infrastructure

I reused the existing Route 53 hosted zone for `jaytillu.space` instead of creating a separate hosted zone for the project.

I also used the same VPC for the application and test environment, avoiding unnecessary networking resources.

The test server used Nginx and a free Let's Encrypt certificate, so I didn't need another Application Load Balancer just to expose its health endpoint over HTTPS.

### NAT Gateway Cost Management

The NAT Gateway was one of the more expensive components relative to the size of the application.

I used it because the private EC2 instance required outbound internet connectivity for package installation, GitHub access, and deployment tasks.

However, I also removed the NAT Gateway when it was not needed between lab sessions and recreated it when required.

This reduced unnecessary hourly charges during idle periods.

For a long-running deployment, I would evaluate VPC endpoints, outbound traffic requirements, and alternative deployment approaches before keeping a NAT Gateway running permanently.

## 3. Resource Cleanup

Once the application was deployed and the necessary screenshots were collected, the environment was ready for cleanup.

The cleanup covered the following project resources:

| Resource | Cleanup Action |
|---|---|
| EventBridge Scheduler | Remove the schedule if created |
| EC2 | Terminate the application and test instances |
| Application Load Balancer | Delete the ALB and target group |
| NAT Gateway | Delete the gateway and release its Elastic IP |
| EBS | Check for unused volumes and snapshots |
| Lambda | Delete `uptime-checker` |
| DynamoDB | Delete `uptime-checks` |
| SNS | Delete `uptime-alerts` |
| CloudWatch | Remove project-specific log groups |
| IAM | Remove unused project-specific roles and policies |
| Route 53 | Delete the `uptime` and `test` DNS records |
| ACM | Remove the project certificate |
| VPC | Remove remaining networking resources |

I retained the main `jaytillu.space` hosted zone because it was not exclusive to this project.

## 4. Cost Verification

My final cost review focuses on making sure no chargeable resources remain after the lab.

The important checks are:

- EC2 instances terminated, with no leftover EBS volumes.
- NAT Gateway deleted and its Elastic IP released.
- Application Load Balancer removed.
- No unused public IPv4 addresses.
- Project-specific DynamoDB, Lambda, and SNS resources removed.
- No scheduled monitoring jobs left running.
- Cost Explorer reviewed for remaining usage after billing data updates.

I also accounted for the fact that stopping an EC2 instance does not eliminate EBS charges, and that NAT Gateways and load balancers can continue billing even when application traffic is zero.

## 5. Key Learnings

The biggest takeaway was that **low application traffic does not necessarily mean low AWS cost**.

Lambda and DynamoDB were suitable for this workload because their usage-based pricing matched the small number of monitoring requests. In contrast, the NAT Gateway and ALB introduced fixed hourly costs regardless of traffic.

The private-subnet architecture was useful for learning AWS networking and security, but it also highlighted the cost of additional infrastructure components.

For future deployments, I would evaluate workload requirements, service pricing models, resource utilization, and expected running hours before finalizing the architecture.