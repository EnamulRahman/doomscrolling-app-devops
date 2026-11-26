---
id: ecs-project
title: Your ECS project
icon: 🚀
project: true
summary: Do it yourself: pick an app, containerise it, build its AWS platform with Terraform (VPC, RDS, ALB, ECS Fargate) and automate everything with CI/CD, going further than the Memos example.
---

# Pick your app and plan the project
@ icon: 🧭 · time: 45 min
This track is **your own project**. Like the Memos example, you'll take an existing app and give it a production-style home on AWS, but this time **you** make the decisions, and you go further: a real database, two tasks with autoscaling, automatic rollback, alarms, and pipelines with security scans.

> ⚙️ **First, tap "My project" in the toolbar** and fill in your app's name, port, health path, GitHub username, domain and Region. Every command and code snippet in this track updates to use your values. Right now it says **{{app}}** on port **{{port}}**, at **https://{{fqdn}}**.

```mermaid caption="What you'll build"
flowchart TB
  U([users]) --> R53["Route 53<br/>{{fqdn}}"] --> ALB["ALB · HTTPS (ACM)"]
  subgraph VPC["VPC · {{region}} · 2 AZs"]
    ALB --> T1["ECS task {{app}}"] & T2["ECS task {{app}}"]
    T1 & T2 --> DB[("RDS Postgres<br/>private subnets")]
  end
  GH["GitHub Actions<br/>test · scan · build · deploy"] --> ECR[(ECR)] --> T1
  CW["CloudWatch alarms → email"] -.-> ALB
```

## Choose an app
Pick something open source that you can run in a container. An app **with a database** teaches the most, because it forces you to solve the data problem the Memos example left open.

| Type | Good examples to consider | You'll practise |
|---|---|---|
| Web app + Postgres | an analytics, bookmarking or link-sharing app | RDS, secrets, migrations |
| Web app + SQLite | a status-page or notes app | EFS, or switching to Postgres |
| Static site / SPA | a game or a docs site | caching, a simple one-stage image |
| Your own app | anything you've written | all of the above |

Check the app's docs for four things, and write them down: **the port it listens on**, **a health or status endpoint**, **its environment variables**, and **where it stores data**.

? Why is an app with a database a better portfolio project than a static site?
- [ ] Databases are cheaper on AWS
- [x] It forces you to handle state properly (RDS, secrets, backups), which is the part interviewers probe hardest
- [ ] Static sites can't run on ECS
- [ ] Databases don't need Terraform
> "Where does the data live, and what happens when a task is replaced?" is the question your project should have a great answer to.

## Set your success criteria
Treat it like an assignment. Mark yourself against this table when you finish:

| Area | Points | Done when |
|---|---|---|
| Board / tickets | 10 | every stage is a ticket, moved as you work |
| Containerisation | 15 | multi-stage, non-root image; runs locally with Compose |
| Terraform | 25 | reusable modules, remote state + locking, no hard-coded secrets |
| Data | 10 | RDS in private subnets; password in Secrets Manager |
| ECS + ALB + HTTPS | 15 | 2 tasks across 2 AZs, HTTPS only, health checks on `{{health}}` |
| CI pipeline | 15 | tests, Trivy and Checkov/tfsec gate the build; image tagged by SHA |
| CD pipeline | 15 | plan on PR, apply on merge, health check, automatic rollback |
| Monitoring | 10 | alarms on 5xx, unhealthy hosts and CPU, emailed to you |
| Docs | 10 | README with both diagrams, costs and trade-offs |
| **Total** | **125** | |

## Create the repo and the board
Create an empty GitHub repo called **{{repo}}**, clone it, and copy your app's source into `app/`.
$ git clone https://github.com/{{github}}/{{repo}}.git && cd {{repo}} && mkdir -p app infra/modules bootstrap .github/workflows
```output
Cloning into '{{repo}}'...
warning: You appear to have cloned an empty repository.
```
Then create a Trello/Jira/GitHub Projects board with one ticket per stage of this track, and columns **To do → In progress → Review → Done**. Reference the ticket number in every commit, e.g. `#5 add RDS module`.

```output
{{repo}}/
├── app/                 # the application source
├── Dockerfile
├── compose.yaml         # local run with a database
├── bootstrap/           # state bucket + OIDC role (applied once)
├── infra/
│   ├── main.tf          # wires the modules together
│   └── modules/         # network, security, ecr, iam, database, alb, ecs, monitoring
└── .github/workflows/   # ci.yml, terraform.yml, deploy.yml, destroy.yml
```

# Run it locally and understand it
@ icon: 🔍 · time: 45 min
Before you containerise anything, run the app the way its README says and learn how it behaves. Most deployment problems come from not knowing your app.

```mermaid
flowchart LR
  A["app on :{{port}}"] -->|reads| E["env vars<br/>DB host, user, password…"]
  A -->|writes| D[("data<br/>files or DB")]
  H["GET {{health}}"] --> A
```

## Find the four facts
Answer these from the README, the code or by running it:

| Question | Why it matters | Where it goes |
|---|---|---|
| What port? (**{{port}}**) | container port, SGs, target group | Dockerfile, Terraform |
| Health endpoint? (**{{health}}**) | ALB health checks, pipeline check | target group, CI |
| Which env vars? | config and secrets | task definition |
| Where's the data? | stateful or not | RDS / EFS |

> ⚠️ No health endpoint? Use a cheap page such as `/` and note it as an improvement. A dedicated endpoint that doesn't touch the database is ideal for liveness checks.

## Check the health endpoint
Run the app however its README says, then:
$ curl -i http://localhost:{{port}}{{health}}
```output
HTTP/1.1 200 OK
Content-Type: application/json

{"status":"ok"}
```
? Why should a load balancer's health check avoid an endpoint that queries the database?
- [ ] It's slower to type
- [x] If the database has a blip, every task fails its health check at once and the ALB marks them all unhealthy, turning a small problem into a full outage
- [ ] Databases block HTTP requests
- [ ] ALBs can't send headers
> Keep liveness checks shallow. Check dependencies in a separate readiness or status endpoint, or with alarms.

# Containerise it
@ icon: 🐳 · time: 60 min
Package the app into a **small, non-root, multi-stage** image, then run it with a real database using Docker Compose.

```mermaid
flowchart LR
  B["build stage<br/>compilers · deps · tests"] -->|copy only the output| R["runtime stage<br/>small base · non-root · :{{port}}"]
```

## Write a multi-stage Dockerfile
Adapt the pattern to your app's language. Example for a **Node.js** app (for Python use `python:3.12-slim` and `pip install --no-cache-dir`; for Go use a static binary on `alpine` or `distroless`):
```dockerfile file=Dockerfile
FROM node:22-alpine AS build
WORKDIR /src
COPY app/package*.json ./
RUN npm ci
COPY app/ ./
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine AS runtime
WORKDIR /app
RUN addgroup -S -g 1001 app && adduser -S -D -u 1001 -G app app
COPY --from=build --chown=app:app /src ./
ENV NODE_ENV=production PORT={{port}}
USER 1001:1001
EXPOSE {{port}}
CMD ["node", "server.js"]
```
Add a `.dockerignore` (`.git`, `node_modules`, `infra/`, `*.md`) so builds are fast and secrets never sneak in.

## Build it and check the size
$ docker build --platform linux/amd64 -t {{app}}:dev .
```output
[+] Building 74.2s (14/14) FINISHED
 => [build 4/6] RUN npm ci
 => [runtime 4/4] COPY --from=build --chown=app:app /src ./
 => naming to docker.io/library/{{app}}:dev
```
$ docker images {{app}}
```output
REPOSITORY   TAG   IMAGE ID       CREATED          SIZE
{{app}}      dev   8c1f2e9a4b7d   12 seconds ago   182MB
```
> 🔧 Build a single-stage version too, and record both sizes in your README, as in the Memos example (2.79 GB → 75.8 MB). Before/after numbers impress reviewers.

## Run it with a database: Compose
```yaml file=compose.yaml
services:
  app:
    build: .
    ports: ["{{port}}:{{port}}"]
    environment:
      DB_HOST: db
      DB_NAME: {{app}}
      DB_USER: {{app}}
      DB_PASSWORD: localdev        # local only: real secrets come from Secrets Manager
    depends_on:
      db: { condition: service_healthy }
  db:
    image: postgres:16-alpine
    environment: { POSTGRES_DB: {{app}}, POSTGRES_USER: {{app}}, POSTGRES_PASSWORD: localdev }
    healthcheck: { test: ["CMD", "pg_isready", "-U", "{{app}}"], interval: 5s, retries: 10 }
    volumes: ["pgdata:/var/lib/postgresql/data"]
volumes:
  pgdata:
```
Use the variable names **your** app expects. Many apps (Umami, most Prisma, Rails and Django apps) take a single `DATABASE_URL` instead:
```yaml
    environment:
      DATABASE_URL: postgresql://{{app}}:localdev@db:5432/{{app}}
```
> 🔧 Read your app's docs for its other required variables too. Umami, for example, also needs `APP_SECRET`: a long random string that you generate once (`openssl rand -hex 32`) and later keep in Secrets Manager.
$ docker compose up -d && curl -s -o /dev/null -w "%{http_code}\n" http://localhost:{{port}}{{health}}
```output
[+] Running 3/3
 ✔ Volume "{{app}}_pgdata"  Created
 ✔ Container {{app}}-db-1   Healthy
 ✔ Container {{app}}-app-1  Started
200
```

## Prove it's not root, and that data survives
$ docker compose exec app id
```output
uid=1001(app) gid=1001(app) groups=1001(app)
```
Create some data in the app, run `docker compose down` (**without** `-v`), then `up` again. Your data is still there because it lives in the volume, not the container. That's the exact property you'll rebuild on AWS with RDS.
? Your teammate runs `docker compose down -v`. What happens to the database?
- [ ] Nothing, because Compose keeps data in the image
- [x] `-v` deletes the named volumes too, so the local data is gone
- [ ] It's backed up automatically
- [ ] Only the app container is removed
> Volumes outlive containers, unless you ask Compose to delete them.

# Bootstrap: state and keyless CI
@ icon: 🪣 · time: 30 min
Two long-lived things come first, in their own `bootstrap/` stack: the **Terraform state bucket** and the **GitHub OIDC role**. This is the same pattern as the Memos example, with one improvement: the trust policy is restricted from day one.

```mermaid
flowchart LR
  subgraph BOOT["bootstrap/ · local state · once"]
    S3[("{{bucket}}<br/>versioned · encrypted")]
    ROLE["role {{app}}-github-actions"]
  end
  GH["GitHub Actions ({{github}}/{{repo}})"] -->|OIDC| ROLE
```

## The state bucket
```hcl file=bootstrap/state.tf
resource "aws_s3_bucket" "state" {
  bucket = "{{bucket}}"
  lifecycle { prevent_destroy = true }
}
resource "aws_s3_bucket_versioning" "state" {
  bucket = aws_s3_bucket.state.id
  versioning_configuration { status = "Enabled" }
}
resource "aws_s3_bucket_public_access_block" "state" {
  bucket                  = aws_s3_bucket.state.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}
```
Add default encryption and a bucket policy denying `aws:SecureTransport = false`.

## OIDC, restricted to main and pull requests
```hcl file=bootstrap/oidc.tf
resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

resource "aws_iam_role" "github_actions" {
  name = "{{app}}-github-actions"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = aws_iam_openid_connect_provider.github.arn }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringEquals = { "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com" }
        StringLike = { "token.actions.githubusercontent.com:sub" = [
          "repo:{{github}}/{{repo}}:ref:refs/heads/main",
          "repo:{{github}}/{{repo}}:pull_request",
        ] }
      }
    }]
  })
}
```
> ⚠️ Start with broad permissions if you must, but write down every AWS service your Terraform touches. In the hardening stage you'll replace admin with exactly those.

## Apply it
$ cd bootstrap && terraform init && terraform apply
```output
Plan: 6 to add, 0 to change, 0 to destroy.
aws_s3_bucket.state: Creation complete after 2s [id={{bucket}}]
aws_iam_role.github_actions: Creation complete after 1s [id={{app}}-github-actions]
Apply complete! Resources: 6 added, 0 changed, 0 destroyed.
```
Save the role ARN as the GitHub Actions secret `AWS_ROLE_ARN`.
? Why does the trust policy allow `pull_request` but name only `main` for branches?
- [ ] Pull requests need admin access
- [x] PRs can run `terraform plan`, but only pushes to `main` can run as the main-branch identity used for apply; feature branches can't assume the role at all
- [ ] It's required by GitHub
- [ ] So forks can deploy
> Tighter still: a separate read-only plan role for PRs, and an apply role tied to a protected `production` environment.

# Terraform foundations
@ icon: 🏗️ · time: 45 min
Set up the main stack in `infra/`: remote state, providers, variables and default tags. Every later stage adds one module.

```mermaid
flowchart TB
  MAIN["infra/main.tf"] --> NET[network] & SEC[security] & ECR[ecr] & IAM[iam]
  MAIN --> DB[database] & ALB[alb] & ECS[ecs] & MON[monitoring]
```

## Backend, provider and tags
```hcl file=infra/provider.tf
terraform {
  required_version = ">= 1.10.0, < 2.0.0"
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 6.0" }
  }
  backend "s3" {
    bucket       = "{{bucket}}"
    key          = "prod/terraform.tfstate"
    region       = "{{region}}"
    encrypt      = true
    use_lockfile = true
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { Project = "{{app}}", ManagedBy = "Terraform" }
  }
}
```

## Variables and values
```hcl file=infra/terraform.tfvars
app_name    = "{{app}}"
region      = "{{region}}"
domain_name = "{{domain}}"
host        = "{{host}}"
app_port    = {{port}}
health_path = "{{health}}"
alert_email = "{{email}}"

vpc_cidr        = "10.0.0.0/16"
azs             = ["{{region}}a", "{{region}}b"]
public_subnets  = ["10.0.1.0/24", "10.0.2.0/24"]
private_subnets = ["10.0.11.0/24", "10.0.12.0/24"]
db_subnets      = ["10.0.21.0/24", "10.0.22.0/24"]
```
> 🔧 **One source of truth for the port.** `app_port` is used by the task definition, the target group and both security group rules. That's the Memos port-drift lesson (5230 vs 8081), designed out from the start.

## Initialise
$ cd ../infra && terraform init
```output
Initializing the backend...
Successfully configured the backend "s3"!
Terraform has been successfully initialized!
```
? Why give the database its **own** subnets (`db_subnets`), separate from the app's private subnets?
- [ ] RDS requires public subnets
- [x] Isolated subnets with no route to the internet: the database is only reachable from inside the VPC, and only from the app's security group
- [ ] To get more IP addresses
- [ ] NAT gateways don't work with RDS
> Three tiers: public (ALB, NAT), private (tasks), isolated (database).

# Network and security groups
@ icon: 🏘️ · time: 60 min
Build the VPC across two AZs, then the three security groups that chain **internet → ALB → app → database**.

```mermaid
flowchart LR
  I((internet)) -->|443/80| ALB[alb-sg]
  ALB -->|"{{port}}"| APP[app-sg]
  APP -->|5432| DB[db-sg]
  APP -->|443 out| NAT((NAT → AWS APIs))
```

## The network module
Write it by hand (VPC, subnets, IGW, NAT, route tables), as in the Memos example, or wrap the community module:
```hcl file=infra/modules/network/main.tf
module "vpc" {
  source  = "terraform-aws-modules/vpc/aws"
  version = "~> 6.0"

  name             = var.name
  cidr             = var.cidr
  azs              = var.azs
  public_subnets   = var.public_subnets
  private_subnets  = var.private_subnets
  database_subnets = var.db_subnets          # isolated: no internet route
  create_database_subnet_group = true

  enable_nat_gateway = true
  single_nat_gateway = var.single_nat_gateway   # true = cheaper; false = one per AZ
}
```
> 🔧 Write down your choice and the trade-off: one NAT saves about $35 a month but is a single point of failure for outbound traffic.

## Three chained security groups
```hcl file=infra/modules/security/main.tf
resource "aws_security_group" "alb" {
  name   = "${var.name}-alb"
  vpc_id = var.vpc_id
}
resource "aws_security_group" "app" {
  name   = "${var.name}-app"
  vpc_id = var.vpc_id
}
resource "aws_security_group" "db" {
  name   = "${var.name}-db"
  vpc_id = var.vpc_id
}

resource "aws_vpc_security_group_ingress_rule" "alb_https" {
  security_group_id = aws_security_group.alb.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}
resource "aws_vpc_security_group_ingress_rule" "app_from_alb" {
  security_group_id            = aws_security_group.app.id
  referenced_security_group_id = aws_security_group.alb.id
  ip_protocol                  = "tcp"
  from_port                    = var.app_port
  to_port                      = var.app_port
}
resource "aws_vpc_security_group_ingress_rule" "db_from_app" {
  security_group_id            = aws_security_group.db.id
  referenced_security_group_id = aws_security_group.app.id
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
}
```
Also add: ALB ingress on 80 (for the redirect), ALB egress to the app SG on `app_port`, app egress 443 (AWS APIs) and app egress to the db SG on 5432.

## Plan and apply the network
$ terraform apply -target=module.network -target=module.security
```output
Plan: 27 to add, 0 to change, 0 to destroy.
module.network.module.vpc.aws_nat_gateway.this[0]: Creation complete after 1m43s
Apply complete! Resources: 27 added, 0 changed, 0 destroyed.
```
? A task can't connect to the database (it times out). The DB SG allows 5432 from the app SG. What else must be true?
- [ ] The ALB must allow 5432
- [x] The app SG must allow **egress** to the DB SG on 5432 (if you've restricted egress), and both must be in the same VPC with routes between the subnets
- [ ] The database needs a public IP
- [ ] Port 5432 must be open to 0.0.0.0/0
> Security groups are stateful for replies, but a restricted egress rule still has to allow the connection to start.

# ECR and IAM roles
@ icon: 🎭 · time: 30 min
A private registry for your images, and the two ECS roles: the **execution role** (ECS itself) and the **task role** (your code).

```mermaid
flowchart LR
  ECS["ECS agent"] -->|execution role| A["pull from ECR<br/>write logs<br/>read the DB secret"]
  APP["{{app}} code"] -->|task role| B["only what your app calls<br/>(e.g. S3 uploads)"]
```

## The registry
```hcl file=infra/modules/ecr/main.tf
resource "aws_ecr_repository" "this" {
  name                 = var.name
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration { scan_on_push = true }
}

resource "aws_ecr_lifecycle_policy" "this" {
  repository = aws_ecr_repository.this.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "keep the last 30 images"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 30 }
      action       = { type = "expire" }
    }]
  })
}
```
> 🔧 Consider putting ECR in `bootstrap/` instead, so destroying the app stack doesn't delete your rollback images. That's the lifecycle lesson from the Memos example.

## Execution and task roles
```hcl file=infra/modules/iam/main.tf
data "aws_iam_policy_document" "ecs_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "execution" {
  name               = "${var.name}-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}
resource "aws_iam_role_policy_attachment" "execution" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}
resource "aws_iam_role_policy" "read_db_secret" {
  role = aws_iam_role.execution.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = var.db_secret_arn }]
  })
}

resource "aws_iam_role" "task" {
  name               = "${var.name}-task"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}
```
? Your app needs to upload files to S3. Which role gets `s3:PutObject`?
- [ ] The execution role
- [x] The task role
- [ ] The GitHub Actions role
- [ ] The ALB
> The task role is for **your code's** AWS calls. The execution role is for ECS starting the task.

# The database
@ icon: 🗄️ · time: 45 min
This is the step the Memos example skipped: **RDS Postgres** in isolated subnets, with the master password created and stored by AWS in **Secrets Manager**. Your tasks become **stateless**, so you can run more than one.

```mermaid
flowchart LR
  T1[task] & T2[task] -->|5432 · db-sg| RDS[("RDS Postgres<br/>db subnets · encrypted<br/>backups 7 days")]
  SM["Secrets Manager<br/>(managed master password)"] -.->|injected at start| T1 & T2
```

## The RDS instance
```hcl file=infra/modules/database/main.tf
resource "aws_db_instance" "this" {
  identifier     = var.name
  engine         = "postgres"
  engine_version = "16"
  instance_class = "db.t4g.micro"

  allocated_storage = 20
  storage_encrypted = true
  db_name           = var.db_name
  username          = var.db_username
  manage_master_user_password = true      # AWS creates + stores it in Secrets Manager

  db_subnet_group_name   = var.db_subnet_group
  vpc_security_group_ids = [var.db_sg_id]
  publicly_accessible    = false

  multi_az                  = var.multi_az         # true in production
  backup_retention_period   = 7
  deletion_protection       = var.deletion_protection
  skip_final_snapshot       = !var.deletion_protection
}

output "endpoint"   { value = aws_db_instance.this.address }
output "secret_arn" { value = aws_db_instance.this.master_user_secret[0].secret_arn }
```
> ⚠️ Multi-AZ roughly doubles the database cost. A sensible split: `multi_az = false` while you build, `true` when you demo, and say so in your README.

## Apply it
$ terraform apply -target=module.database
```output
module.database.aws_db_instance.this: Still creating... [6m0s elapsed]
module.database.aws_db_instance.this: Creation complete after 6m41s [id={{app}}]
Apply complete! Resources: 1 added, 0 changed, 0 destroyed.
```
? Why `manage_master_user_password = true` instead of a `password = var.db_password` variable?
- [ ] It's faster
- [x] The password is generated and stored in Secrets Manager by AWS, never appears in tfvars, Git or plan output, and can be rotated
- [ ] RDS requires it
- [ ] Variables can't hold passwords
> The secret never passes through your hands. (State may still hold the secret's **ARN**, which isn't sensitive.)

# Load balancer, HTTPS and DNS
@ icon: ⚖️ · time: 45 min
An internet-facing ALB in the public subnets, a free **ACM** certificate validated automatically through Route 53, and an **alias** record for **{{fqdn}}**.

```mermaid
flowchart LR
  U([browser]) -->|"https://{{fqdn}}"| R53[Route 53 alias] --> L443[":443 · ACM cert"]
  U -->|"http://"| L80[":80"] -->|301| L443
  L443 --> TG["target group · ip · {{port}}<br/>health {{health}}"]
```

## Certificate with DNS validation
```hcl file=infra/modules/alb/acm.tf
resource "aws_acm_certificate" "this" {
  domain_name       = var.fqdn
  validation_method = "DNS"
  lifecycle { create_before_destroy = true }
}

resource "aws_route53_record" "validation" {
  for_each = {
    for o in aws_acm_certificate.this.domain_validation_options : o.domain_name => o
  }
  zone_id = var.zone_id
  name    = each.value.resource_record_name
  type    = each.value.resource_record_type
  records = [each.value.resource_record_value]
  ttl     = 60
}

resource "aws_acm_certificate_validation" "this" {
  certificate_arn         = aws_acm_certificate.this.arn
  validation_record_fqdns = [for r in aws_route53_record.validation : r.fqdn]
}
```

## ALB, target group and listeners
```hcl file=infra/modules/alb/main.tf
resource "aws_lb" "this" {
  name                       = var.name
  load_balancer_type         = "application"
  subnets                    = var.public_subnets
  security_groups            = [var.alb_sg_id]
  drop_invalid_header_fields = true
}

resource "aws_lb_target_group" "this" {
  name        = var.name
  port        = var.app_port
  protocol    = "HTTP"
  vpc_id      = var.vpc_id
  target_type = "ip"
  deregistration_delay = 30
  health_check {
    path                = var.health_path          # {{health}}, not "/"
    matcher             = "200"
    interval            = 15
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }
}

resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.this.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = aws_acm_certificate_validation.this.certificate_arn
  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.this.arn
  }
}
```
Add the port-80 listener with a `redirect` to 443 (`HTTP_301`), exactly as in the Memos example.

## Point the domain at the ALB
```hcl file=infra/modules/alb/dns.tf
resource "aws_route53_record" "app" {
  zone_id = var.zone_id
  name    = var.fqdn                    # {{fqdn}}
  type    = "A"
  alias {
    name                   = aws_lb.this.dns_name
    zone_id                = aws_lb.this.zone_id
    evaluate_target_health = true
  }
}
```
$ terraform apply -target=module.alb
```output
module.alb.aws_acm_certificate_validation.this: Creation complete after 1m4s
module.alb.aws_lb.this: Creation complete after 2m28s
module.alb.aws_route53_record.app: Creation complete after 38s
Apply complete! Resources: 9 added, 0 changed, 0 destroyed.
```
? Why does the target group check **{{health}}** with `matcher = "200"`, rather than `/` with `200-399`?
- [ ] `/` isn't allowed
- [x] A dedicated endpoint returning exactly 200 measures "is the app alive" precisely, and redirects or slow UI pages can't fake health; it also matches what the pipeline checks
- [ ] ALBs only accept 200
- [ ] It saves money
> One shared definition of healthy, used by the ALB and the pipeline alike. That fixes another Memos limitation.

# The ECS service
@ icon: 🚀 · time: 60 min
Now run the app: a cluster, a task definition that pulls the DB secret at start-up, and a service with **2 tasks**, **automatic rollback** and **autoscaling**.

```mermaid
flowchart TB
  SVC["ECS service · desired 2<br/>circuit breaker + rollback"] --> T1["task · AZ a"] & T2["task · AZ b"]
  AS["autoscaling<br/>CPU 60% · 2→6 tasks"] -.-> SVC
  T1 & T2 --> LOGS["CloudWatch Logs /ecs/{{app}}"]
```

## Cluster and task definition
```hcl file=infra/modules/ecs/main.tf
resource "aws_ecs_cluster" "this" {
  name = var.name
  setting {
    name  = "containerInsights"
    value = "enabled"            # task-level CPU/memory metrics (small extra cost)
  }
}

resource "aws_cloudwatch_log_group" "this" {
  name              = "/ecs/${var.name}"
  retention_in_days = 30
}

resource "aws_ecs_task_definition" "this" {
  family                   = var.name
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024
  execution_role_arn       = var.execution_role_arn
  task_role_arn            = var.task_role_arn
  container_definitions = jsonencode([{
    name         = var.name
    image        = var.image
    essential    = true
    portMappings = [{ containerPort = var.app_port, protocol = "tcp" }]
    environment = [
      { name = "DB_HOST", value = var.db_host },
      { name = "DB_NAME", value = var.db_name },
    ]
    secrets = [
      { name = "DB_USER",     valueFrom = "${var.db_secret_arn}:username::" },
      { name = "DB_PASSWORD", valueFrom = "${var.db_secret_arn}:password::" },
    ]
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        "awslogs-group"         = aws_cloudwatch_log_group.this.name
        "awslogs-region"        = var.region
        "awslogs-stream-prefix" = "app"
      }
    }
  }])
}
```
`valueFrom = "<secret ARN>:password::"` picks one JSON key out of the secret, so the password reaches the app as an environment variable without ever being written down.

## If your app wants one DATABASE_URL
ECS can inject a whole secret, or one JSON key of it, but it **can't glue pieces together** into `postgresql://user:password@host:5432/db`. And because `manage_master_user_password = true`, Terraform never sees the password, so it can't build the URL either. The clean fix: keep injecting the parts as above (`DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`) and let a tiny entrypoint assemble the URL inside the container at start-up.
```sh file=docker-entrypoint.sh
#!/bin/sh
set -e
# Build DATABASE_URL from the parts ECS injected. URL-encode user and password:
# RDS-generated passwords can contain characters like # ? % that would break a URL.
if [ -z "$DATABASE_URL" ] && [ -n "$DB_HOST" ]; then
  DATABASE_URL=$(node -e 'const e = encodeURIComponent, v = process.env;
    console.log(`postgresql://${e(v.DB_USER)}:${e(v.DB_PASSWORD)}@${v.DB_HOST}:5432/${v.DB_NAME}?sslmode=require`)')
  export DATABASE_URL
fi
exec "$@"
```
Then wire it into the Dockerfile's final stage, keeping the app's original start command:
```dockerfile
COPY --chmod=755 docker-entrypoint.sh /usr/local/bin/
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["<the image's original start command>"]
```
- `node -e` works in Node-based images (Umami is one). In a Python image, use `python3 -c` with `urllib.parse.quote`.
- `?sslmode=require`: RDS for PostgreSQL 15+ refuses unencrypted connections by default (`rds.force_ssl = 1`).
- Locally, Compose sets `DATABASE_URL` directly, so the script leaves it alone. The same image works in both places.
- Other secrets the app needs (e.g. Umami's `APP_SECRET`) go in their own Secrets Manager secret, created once by hand or with Terraform, and are added to the `secrets` list like the password. Give the execution role `secretsmanager:GetSecretValue` on that ARN too.

> 🔧 Check it worked from CloudWatch Logs: the app should log a successful database connection or migration. A `P1000`/`authentication failed` error usually means an un-encoded special character; `no pg_hba.conf entry … no encryption` means `sslmode` is missing.

## The service, with rollback
```hcl file=infra/modules/ecs/service.tf
resource "aws_ecs_service" "this" {
  name            = var.name
  cluster         = aws_ecs_cluster.this.id
  task_definition = aws_ecs_task_definition.this.arn
  desired_count   = 2
  launch_type     = "FARGATE"
  health_check_grace_period_seconds = 60

  network_configuration {
    subnets          = var.private_subnets
    security_groups  = [var.app_sg_id]
    assign_public_ip = false
  }
  load_balancer {
    target_group_arn = var.target_group_arn
    container_name   = var.name
    container_port   = var.app_port
  }
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  lifecycle { ignore_changes = [desired_count] }   # let autoscaling own it
}
```

## Autoscaling on CPU
```hcl file=infra/modules/ecs/autoscaling.tf
resource "aws_appautoscaling_target" "this" {
  service_namespace  = "ecs"
  resource_id        = "service/${aws_ecs_cluster.this.name}/${aws_ecs_service.this.name}"
  scalable_dimension = "ecs:service:DesiredCount"
  min_capacity       = 2
  max_capacity       = 6
}

resource "aws_appautoscaling_policy" "cpu" {
  name               = "${var.name}-cpu"
  policy_type        = "TargetTrackingScaling"
  service_namespace  = aws_appautoscaling_target.this.service_namespace
  resource_id        = aws_appautoscaling_target.this.resource_id
  scalable_dimension = aws_appautoscaling_target.this.scalable_dimension
  target_tracking_scaling_policy_configuration {
    target_value = 60
    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}
```

## Push a first image and go live
In `infra/main.tf`, pass the image to the ECS module as `image = "${module.ecr.repository_url}:${var.image_tag}"`, with `variable "image_tag" {}` declared (no default, so a deploy always names its SHA).
$ aws ecr get-login-password --region {{region}} | docker login --username AWS --password-stdin {{account}}.dkr.ecr.{{region}}.amazonaws.com
```output
Login Succeeded
```
$ docker tag {{app}}:dev {{ecr}}:$(git rev-parse HEAD) && docker push {{ecr}}:$(git rev-parse HEAD)
```output
The push refers to repository [{{ecr}}]
3f9c2e1…: digest: sha256:91ab… size: 2414
```
$ terraform apply -var="image_tag=$(git rev-parse HEAD)"
```output
module.ecs.aws_ecs_service.this: Creation complete after 3s
Apply complete! Resources: 8 added, 0 changed, 0 destroyed.
```
$ curl -s -o /dev/null -w "%{http_code}\n" https://{{fqdn}}{{health}}
```output
200
```
🎉 **{{app}} is live at https://{{fqdn}}.** Run any database migrations your app needs (many run them on start-up, otherwise use a one-off ECS task with `aws ecs run-task`).
? Why `lifecycle { ignore_changes = [desired_count] }` on the service?
- [ ] To stop the service ever scaling
- [x] Autoscaling changes the desired count at runtime; without this, every `terraform apply` would reset it back to 2
- [ ] Fargate requires it
- [ ] To speed up applies
> Decide who owns each setting: Terraform owns the minimum and maximum, autoscaling owns the current count.

# CI pipeline: test, scan, build
@ icon: 🧪 · time: 45 min
Every push and pull request runs the app's tests and the security scans. Only a clean build gets pushed to ECR, tagged with the commit SHA.

```mermaid
flowchart LR
  P[push / PR] --> T[unit tests] --> CK["Checkov / tfsec<br/>(IaC + Dockerfile)"] --> B[docker build] --> TV["Trivy<br/>(image)"]
  TV -->|main only| PUSH["push {{app}}:sha to ECR"]
```

## The CI workflow
```yaml file=.github/workflows/ci.yml
name: CI
on:
  pull_request:
  push:
    branches: [main]
permissions:
  id-token: write
  contents: read
env:
  AWS_REGION: {{region}}
  ECR_REPOSITORY: {{app}}
  IMAGE_TAG: ${{ github.sha }}
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Unit tests
        run: |
          cd app
          npm ci && npm test            # use your app's own test command
      - name: Checkov (Terraform + Dockerfile)
        uses: bridgecrewio/checkov-action@v12
        with:
          directory: .
          framework: terraform,dockerfile
          soft_fail: false
      - name: Build
        run: docker build -t "$ECR_REPOSITORY:$IMAGE_TAG" .
      - name: Trivy (fail on fixable HIGH/CRITICAL)
        uses: aquasecurity/trivy-action@0.28.0   # pin to a full commit SHA in real use
        with:
          image-ref: ${{ env.ECR_REPOSITORY }}:${{ env.IMAGE_TAG }}
          severity: CRITICAL,HIGH
          ignore-unfixed: true
          exit-code: '1'
```

## Push only from main
```yaml file=.github/workflows/ci.yml
      - if: github.ref == 'refs/heads/main'
        uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: ${{ secrets.AWS_ROLE_ARN }}
          aws-region: ${{ env.AWS_REGION }}
      - if: github.ref == 'refs/heads/main'
        id: ecr
        uses: aws-actions/amazon-ecr-login@v2
      - if: github.ref == 'refs/heads/main'
        name: Push (reuse if this SHA already exists)
        run: |
          IMAGE="${{ steps.ecr.outputs.registry }}/$ECR_REPOSITORY:$IMAGE_TAG"
          if aws ecr describe-images --repository-name "$ECR_REPOSITORY" --image-ids imageTag="$IMAGE_TAG" >/dev/null 2>&1; then
            echo "Image exists, reusing it"
          else
            docker tag "$ECR_REPOSITORY:$IMAGE_TAG" "$IMAGE" && docker push "$IMAGE"
          fi
```
> 🔧 Turn on **branch protection** for `main`: require the CI check to pass and one review before merging.

? A pull request's Trivy step finds a CRITICAL CVE with a fix available. What happens?
- [ ] The image is pushed with a warning
- [x] The job fails, so the PR can't merge (with branch protection), and nothing is pushed to ECR
- [ ] Trivy fixes it automatically
- [ ] ECR rejects the image later
> Fail early, before anything reaches the registry. Usually the fix is a newer base image.

# CD pipeline: Terraform and deploy
@ icon: 🔁 · time: 60 min
Infrastructure changes get a **plan on every PR** and an **apply on merge**. App releases deploy the new SHA, wait for the service to settle, health-check it, and rely on the **circuit breaker** to roll back.

```mermaid
flowchart LR
  PR["PR touching infra/"] --> PL["plan, posted as a PR comment"]
  M["merge to main"] --> AP["apply (approval gate)"]
  CI["CI pushed :sha"] --> DEP["deploy: apply -var image_tag=sha"] --> W["wait services-stable"] --> H{"curl {{health}}"}
  H -->|200| OK[✅]
  H -->|fail| X["❌ red run · circuit breaker rolls back"]
```

## Terraform: plan on PR, apply on main
```yaml file=.github/workflows/terraform.yml
name: Terraform
on:
  pull_request:
    paths: ['infra/**']
  push:
    branches: [main]
    paths: ['infra/**']
concurrency: { group: terraform-prod, cancel-in-progress: false }
permissions: { id-token: write, contents: read, pull-requests: write }
jobs:
  plan:
    if: github.event_name == 'pull_request'
    runs-on: ubuntu-latest
    defaults: { run: { working-directory: infra } }
    steps:
      - uses: actions/checkout@v4
      - uses: aws-actions/configure-aws-credentials@v4
        with: { role-to-assume: "${{ secrets.AWS_ROLE_ARN }}", aws-region: "{{region}}" }
      - uses: hashicorp/setup-terraform@v3
      - run: terraform fmt -check -recursive
      - run: terraform init -input=false
      - run: terraform validate
      - id: plan
        run: terraform plan -input=false -no-color -var="image_tag=${{ vars.LIVE_IMAGE_TAG }}"
      - uses: actions/github-script@v7
        env:
          PLAN: ${{ steps.plan.outputs.stdout }}
        with:
          script: |
            const out = process.env.PLAN.slice(-60000);
            await github.rest.issues.createComment({ ...context.repo, issue_number: context.issue.number,
              body: "### Terraform plan\n```\n" + out + "\n```" });
  apply:
    if: github.event_name == 'push'
    runs-on: ubuntu-latest
    environment: production          # required reviewers = an approval gate
    defaults: { run: { working-directory: infra } }
    steps:
      - uses: actions/checkout@v4
      - uses: aws-actions/configure-aws-credentials@v4
        with: { role-to-assume: "${{ secrets.AWS_ROLE_ARN }}", aws-region: "{{region}}" }
      - uses: hashicorp/setup-terraform@v3
      - run: terraform init -input=false
      - run: terraform plan -input=false -out=tfplan -var="image_tag=${{ vars.LIVE_IMAGE_TAG }}"
      - run: terraform apply -input=false tfplan
```
Create a `production` environment in GitHub with **required reviewers**, so applies wait for approval.

## Deploy: after CI succeeds on main
```yaml file=.github/workflows/deploy.yml
name: Deploy
on:
  workflow_run:
    workflows: ["CI"]
    types: [completed]
    branches: [main]
  workflow_dispatch:
    inputs:
      image_tag: { description: "Commit SHA to deploy (for rollbacks)", required: true }
concurrency: { group: terraform-prod, cancel-in-progress: false }
permissions: { id-token: write, contents: read }
jobs:
  deploy:
    if: github.event_name == 'workflow_dispatch' || github.event.workflow_run.conclusion == 'success'
    runs-on: ubuntu-latest
    environment: production
    env:
      TAG: ${{ inputs.image_tag || github.event.workflow_run.head_sha }}
    steps:
      - uses: actions/checkout@v4
      - uses: aws-actions/configure-aws-credentials@v4
        with: { role-to-assume: "${{ secrets.AWS_ROLE_ARN }}", aws-region: "{{region}}" }
      - uses: hashicorp/setup-terraform@v3
      - working-directory: infra
        run: |
          terraform init -input=false
          terraform apply -input=false -auto-approve -var="image_tag=$TAG"
      - run: aws ecs wait services-stable --cluster {{app}} --services {{app}}
      - run: |
          code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 15 https://{{fqdn}}{{health}})
          [ "$code" = "200" ] || { echo "Health check failed: $code"; exit 1; }
```
Both workflows share the `terraform-prod` concurrency group, so they never apply at the same time. Store the live tag in the repo variable `LIVE_IMAGE_TAG` (or read it from SSM), so infrastructure-only plans don't try to change the image.

## Practise a rollback
Deploy a deliberately broken version (e.g. make `{{health}}` return 500). Watch the circuit breaker roll back, then roll back explicitly to a known-good SHA:
$ gh workflow run deploy.yml -f image_tag=5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e
```output
✓ Created workflow_dispatch event for deploy.yml at main
```
? Why do both workflows share one `concurrency` group?
- [ ] To share runners
- [x] They both run `terraform apply` on the same state, so they must queue rather than fight over the lock or apply on top of each other
- [ ] GitHub requires it
- [ ] To make deploys faster
> One state, one writer at a time.

# Monitoring and alerts
@ icon: 📈 · time: 45 min
Find out about problems **before your users do**: alarms on the signals that matter, sent to **{{email}}**.

```mermaid
flowchart LR
  ALB["ALB metrics<br/>5xx · latency · unhealthy hosts"] --> A{CloudWatch alarms}
  ECS["ECS metrics<br/>CPU · memory"] --> A
  RDS["RDS metrics<br/>CPU · free storage"] --> A
  A --> SNS["SNS topic"] --> M["📧 {{email}}"]
```

## An alert topic
```hcl file=infra/modules/monitoring/main.tf
resource "aws_sns_topic" "alerts" { name = "${var.name}-alerts" }

resource "aws_sns_topic_subscription" "email" {
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email          # confirm the subscription email AWS sends you
}
```

## The alarms that matter
```hcl file=infra/modules/monitoring/alarms.tf
resource "aws_cloudwatch_metric_alarm" "alb_5xx" {
  alarm_name          = "${var.name}-target-5xx"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "HTTPCode_Target_5XX_Count"
  dimensions          = { LoadBalancer = var.alb_arn_suffix, TargetGroup = var.tg_arn_suffix }
  statistic           = "Sum"
  period              = 60
  evaluation_periods  = 5
  threshold           = 10
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}

resource "aws_cloudwatch_metric_alarm" "unhealthy" {
  alarm_name          = "${var.name}-unhealthy-hosts"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "UnHealthyHostCount"
  dimensions          = { LoadBalancer = var.alb_arn_suffix, TargetGroup = var.tg_arn_suffix }
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 3
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  alarm_actions       = [aws_sns_topic.alerts.arn]
}
```
Add a CPU alarm on the ECS service (`AWS/ECS`, `CPUUtilization`, dimensions `ClusterName` and `ServiceName`) and a `FreeStorageSpace` alarm on RDS.

## A dashboard and log queries
Build a CloudWatch dashboard (in Terraform with `aws_cloudwatch_dashboard`, or by hand, then exported) showing request count, 5xx, p95 latency, healthy hosts, task count, CPU and memory. Save a Logs Insights query for errors:
```output
fields @timestamp, @message
| filter @logStream like /app/ and @message like /(?i)error/
| sort @timestamp desc
| limit 50
```
? Why alarm on `UnHealthyHostCount` as well as 5xx?
- [ ] They measure the same thing
- [x] Unhealthy hosts warn you that capacity is failing even before users see errors, because the ALB routes around a bad task
- [ ] 5xx alarms don't work on ALBs
- [ ] It's free
> Leading indicators beat lagging ones.

# Security hardening
@ icon: 🛡️ · time: 45 min
Close the gaps a reviewer would find. Each item is a line you can write in your README.

```mermaid
flowchart LR
  A["least-privilege CI role"] --> B["actions pinned to SHAs"] --> C["Dependabot / Renovate"] --> D["WAF on the ALB (optional)"] --> E["no SSH, no public IPs"]
```

## Replace admin with exact permissions
List the services your Terraform touches (EC2/VPC, ELB, ECS, ECR, IAM for the two roles, RDS, ACM, Route 53, CloudWatch, SNS, Secrets Manager, Application Auto Scaling, and S3 for state), and give the CI role only those, scoped by tag or ARN where you can. Then confirm nothing broke:
$ terraform plan -input=false
```output
No changes. Your infrastructure matches the configuration.
```
> 🔧 IAM Access Analyzer can **generate a policy from CloudTrail activity**, a great way to discover exactly what your pipeline used.

## Pin and update dependencies
- Pin every third-party action to a **full commit SHA** (keep the version in a comment).
- Add **Dependabot** (or Renovate) for GitHub Actions, Docker base images and your app's packages.
- Keep `scan_on_push` on in ECR, and re-run Trivy on a schedule to catch new CVEs in old images.
```yaml file=.github/dependabot.yml
version: 2
updates:
  - { package-ecosystem: github-actions, directory: "/", schedule: { interval: weekly } }
  - { package-ecosystem: docker, directory: "/", schedule: { interval: weekly } }
```
? Why pin GitHub Actions to commit SHAs rather than tags like `@v4`?
- [ ] SHAs run faster
- [x] A tag can be moved to point at different (possibly malicious) code; a commit SHA can't, and your workflow runs with access to your AWS role
- [ ] Tags don't work with OIDC
- [ ] GitHub requires it
> Supply-chain safety: Dependabot can still bump the SHAs for you.

# Docs, diagrams and the demo
@ icon: 📐 · time: 60 min
Reviewers read the README before they read any code. Make it the best part of the project.

```mermaid caption="Diagram 1: request flow"
flowchart LR
  U([user]) --> R53[Route 53] --> ALB["ALB · HTTPS"] --> T["ECS tasks ×2<br/>private subnets"] --> DB[("RDS")]
```

## Diagram 2: delivery flow
```mermaid
flowchart LR
  DEV[developer] --> PR[pull request] --> CI["CI: tests · Checkov · Trivy"] --> M[merge] --> ECR[(ECR :sha)]
  M --> TF["Terraform: plan → approve → apply"]
  ECR --> DEP["Deploy: apply image_tag · health check"] --> ECS[ECS]
```
Draw both in draw.io or Excalidraw with AWS icons, and put them at the top of your README.

## The README checklist
- what the app is, the live URL (**https://{{fqdn}}**) and a screenshot
- **both diagrams**
- the stack, and **why** each choice (Fargate vs EC2, one NAT vs two, RDS vs EFS)
- image size before/after, deploy time, monthly cost estimate
- how to deploy, roll back and destroy
- **known limitations and next steps**, said honestly
- screenshots: pipeline runs, the certificate, the healthy target group, an alarm email

## Practise the pitch
Rewrite the 60-second pitch from the Interview module for **{{app}}**, and rehearse three stories: one about containerising, one about Terraform, and one about a pipeline failure you fixed.
? An interviewer asks "what would you improve next?" What's the strongest kind of answer?
- [ ] "Nothing, it's finished"
- [x] One specific, prioritised improvement with the reason and the how, e.g. "Multi-AZ RDS and a second NAT, because today a single AZ failure would take out writes and outbound traffic"
- [ ] A long list of every AWS service
- [ ] "Move to Kubernetes"
> Specific, prioritised and justified answers show engineering judgement.

# Clean up
@ icon: 🧹 · time: 20 min
NAT gateways, the ALB, RDS and Container Insights all cost money every hour. When you're not demoing, tear the stack down. Your code, images (if ECR is in bootstrap) and state remain.

```mermaid
flowchart LR
  A["(optional) final RDS snapshot"] --> B["terraform destroy (infra/)"] --> C["check the console:<br/>LBs · NAT · RDS · EIPs"] --> D["keep bootstrap/"]
```

## A manual destroy workflow
```yaml file=.github/workflows/destroy.yml
name: Destroy
on: workflow_dispatch            # never automatic
permissions: { id-token: write, contents: read }
jobs:
  destroy:
    runs-on: ubuntu-latest
    environment: production      # requires approval
    steps:
      - uses: actions/checkout@v4
      - uses: aws-actions/configure-aws-credentials@v4
        with: { role-to-assume: "${{ secrets.AWS_ROLE_ARN }}", aws-region: "{{region}}" }
      - uses: hashicorp/setup-terraform@v3
      - working-directory: infra
        run: terraform init -input=false && terraform destroy -input=false -auto-approve -var="image_tag=${{ vars.LIVE_IMAGE_TAG }}"
```

## Destroy and check
$ cd infra && terraform destroy -var="image_tag=$(git rev-parse HEAD)"
```output
Plan: 0 to add, 0 to change, 58 to destroy.
module.database.aws_db_instance.this: Destruction complete after 5m12s
module.network.module.vpc.aws_nat_gateway.this[0]: Destruction complete after 1m1s
Destroy complete! Resources: 58 destroyed.
```
$ aws rds describe-db-instances --region {{region}} --query "DBInstances[].DBInstanceIdentifier"
```output
[]
```
? With `deletion_protection = true` on RDS, what happens when you run `terraform destroy`?
- [ ] The database is deleted anyway
- [x] The destroy fails on the database until you set it to false and apply first, which is a deliberate safety catch
- [ ] Terraform skips it silently
- [ ] AWS takes a snapshot and deletes it
> Protection for production data. For a practice project, turn it off (and take a final snapshot) before destroying.
