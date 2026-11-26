---
id: eks-project
title: Your EKS project
icon: 🛳️
project: true
summary: Take the same app onto Kubernetes: an EKS cluster with Terraform, your app as a Helm chart, NGINX ingress with automatic HTTPS and DNS, secrets from AWS, autoscaling, monitoring and a Helm-based pipeline.
---

# Plan the move to Kubernetes
@ icon: 🧭 · time: 30 min
This track runs **your app ({{app}})** on **Amazon EKS** instead of ECS. If you've finished **Your ECS project**, you'll reuse a lot: the Dockerfile, the bootstrap stack, the ECR image and the CI build. If not, do the first four stages of that track (pick, run, containerise, bootstrap) first.

> ⚙️ Values come from **My project** in the toolbar: **{{app}}** on port **{{port}}**, health **{{health}}**, served at **https://{{fqdn}}** in **{{region}}**.

```mermaid caption="Where you're heading"
flowchart LR
  U([users]) --> R53["Route 53<br/>(ExternalDNS)"] --> NLB[NLB] --> IC["NGINX ingress<br/>(cert-manager TLS)"]
  IC --> SVC["Service {{app}}"] --> P["pods ×2–6<br/>(HPA)"]
  P --> RDS[("RDS Postgres")]
  ESO["External Secrets"] -.->|DB password| P
```

## ECS → EKS: what changes
| Job | Your ECS project | This track |
|---|---|---|
| Run containers | ECS service + task definition | Deployment + pod spec (in a Helm chart) |
| Front door | ALB + listeners | NLB → NGINX Ingress Controller |
| Certificate | ACM | cert-manager + Let's Encrypt |
| DNS | Route 53 record in Terraform | ExternalDNS (automatic) |
| DB password | task definition `secrets` | External Secrets Operator → Kubernetes Secret |
| Scaling | Application Auto Scaling | HorizontalPodAutoscaler |
| Deploy | `terraform apply -var image_tag` | `helm upgrade --install --atomic` |
| Rollback | circuit breaker | `--atomic` / `helm rollback` |

> ⚠️ **Cost:** EKS adds about $0.10/hour for the control plane, on top of the nodes, NAT, NLB and RDS. Expect roughly **$8–12 a day** while it runs. Destroy at the end of each session.

## Your criteria
| Area | Points | Done when |
|---|---|---|
| Terraform: VPC + EKS modules, access entries, IRSA | 25 | `kubectl get nodes` works for you and for CI |
| Helm chart for {{app}} | 20 | `helm lint` clean; probes, limits, securityContext, HPA |
| Ingress, TLS, DNS | 15 | https://{{fqdn}} has a valid padlock with no manual DNS |
| Secrets | 10 | the DB password never appears in Git or in values files |
| Monitoring | 10 | Grafana dashboard + one alert rule |
| Pipeline | 20 | scan → build → push → `helm upgrade --atomic` → health check |
| README: ECS vs EKS comparison | 10 | cost, complexity and when you'd pick each |
| **Total** | **110** | |

# Practise on kind with your image
@ icon: 🧪 · time: 30 min
Before paying for EKS, prove your image and manifests work on a **free local cluster**.

## Create a cluster and load your image
$ kind create cluster --name {{app}}
```output
Creating cluster "{{app}}" ...
 ✓ Starting control-plane 🕹️
Set kubectl context to "kind-{{app}}"
```
`kind load` copies your local image into the cluster's nodes, so no registry is needed:
$ kind load docker-image {{app}}:dev --name {{app}}
```output
Image: "{{app}}:dev" with ID "sha256:8c1f…" not yet present on node "{{app}}-control-plane", loading...
```

## Run it with a throwaway database
$ kubectl create deployment db --image=postgres:16-alpine && kubectl set env deployment/db POSTGRES_PASSWORD=localdev POSTGRES_USER={{app}} POSTGRES_DB={{app}} && kubectl expose deployment db --port=5432
```output
deployment.apps/db created
deployment.apps/db env updated
service/db exposed
```
$ kubectl create deployment {{app}} --image={{app}}:dev --port={{port}} && kubectl set env deployment/{{app}} DB_HOST=db DB_NAME={{app}} DB_USER={{app}} DB_PASSWORD=localdev
```output
deployment.apps/{{app}} created
deployment.apps/{{app}} env updated
```
$ kubectl port-forward deployment/{{app}} {{port}}:{{port}}
```output
Forwarding from 127.0.0.1:{{port}} -> {{port}}
```
Visit http://localhost:{{port}}. When you're done: `kind delete cluster --name {{app}}`.
? `kubectl get pods` shows your app in `ErrImagePull`, even though `{{app}}:dev` exists locally. What's the likely cause?
- [ ] The port is wrong
- [x] The image wasn't loaded into kind (or the pull policy forces a registry pull); `kind load docker-image` copies it into the nodes
- [ ] The database isn't ready
- [ ] kind can't run images
> kind's nodes are separate containers with their own image store. Also avoid the `:latest` tag locally: it defaults to `imagePullPolicy: Always`.

# Terraform: VPC and EKS
@ icon: 🏗️ · time: 90 min
A new `infra-eks/` stack (or an `envs/eks` folder) reusing your bootstrap state bucket, with a new state key.

```mermaid
flowchart TB
  VPC["vpc module<br/>public (LB-tagged) · private · database subnets"] --> EKS["eks module<br/>managed node group · access entries · IRSA"]
  EKS --> ADD["addons stack<br/>ingress · cert-manager · ExternalDNS · ESO · monitoring"]
```

## Backend with its own key
```hcl file=infra-eks/provider.tf
terraform {
  backend "s3" {
    bucket       = "{{bucket}}"
    key          = "eks/terraform.tfstate"     # separate from the ECS stack's state
    region       = "{{region}}"
    encrypt      = true
    use_lockfile = true
  }
}
```

## VPC tagged for Kubernetes load balancers
```hcl file=infra-eks/main.tf
module "vpc" {
  source  = "terraform-aws-modules/vpc/aws"
  version = "~> 6.0"

  name             = "{{app}}-eks"
  cidr             = "10.1.0.0/16"             # doesn't overlap the ECS VPC
  azs              = ["{{region}}a", "{{region}}b", "{{region}}c"]
  public_subnets   = ["10.1.1.0/24", "10.1.2.0/24", "10.1.3.0/24"]
  private_subnets  = ["10.1.11.0/24", "10.1.12.0/24", "10.1.13.0/24"]
  database_subnets = ["10.1.21.0/24", "10.1.22.0/24", "10.1.23.0/24"]
  create_database_subnet_group = true

  enable_nat_gateway = true
  single_nat_gateway = true
  public_subnet_tags  = { "kubernetes.io/role/elb" = 1 }
  private_subnet_tags = { "kubernetes.io/role/internal-elb" = 1 }
}
```

## The cluster
```hcl file=infra-eks/main.tf
module "eks" {
  source  = "terraform-aws-modules/eks/aws"
  version = "~> 21.0"

  name                                     = "{{app}}"
  kubernetes_version                       = var.kubernetes_version
  vpc_id                                   = module.vpc.vpc_id
  subnet_ids                               = module.vpc.private_subnets
  endpoint_public_access                   = true      # lab: restrict CIDRs or go private later
  enable_cluster_creator_admin_permissions = true

  eks_managed_node_groups = {
    default = { instance_types = ["t3.large"], min_size = 2, max_size = 4, desired_size = 2 }
  }

  access_entries = {
    ci = {
      principal_arn = "arn:aws:iam::{{account}}:role/{{app}}-github-actions"
      policy_associations = {
        deploy = {
          policy_arn   = "arn:aws:eks::aws:cluster-access-policy/AmazonEKSEditPolicy"
          access_scope = { type = "namespace", namespaces = ["{{app}}"] }
        }
      }
    }
  }
}
```
> 🔧 The CI role only gets **edit** rights in the **{{app}}** namespace, not cluster admin. That's least privilege from day one.

## Apply and connect
$ cd infra-eks && terraform init && terraform apply
```output
Plan: 64 to add, 0 to change, 0 to destroy.
module.eks.aws_eks_cluster.this[0]: Creation complete after 9m51s [id={{app}}]
Apply complete! Resources: 64 added, 0 changed, 0 destroyed.
```
$ aws eks update-kubeconfig --region {{region}} --name {{app}} && kubectl get nodes
```output
Added new context arn:aws:eks:{{region}}:{{account}}:cluster/{{app}} to ~/.kube/config
NAME                                          STATUS   ROLES    AGE
ip-10-1-11-42.{{region}}.compute.internal     Ready    <none>   2m
ip-10-1-12-187.{{region}}.compute.internal    Ready    <none>   2m
```
? Why is the CI role's access entry scoped to the `{{app}}` namespace with `AmazonEKSEditPolicy`?
- [ ] EKS doesn't allow cluster-wide policies
- [x] The pipeline only needs to deploy the app; if its credentials leaked, the blast radius is one namespace, not the whole cluster
- [ ] Edit is faster than admin
- [ ] Helm requires namespaced access
> Least privilege for CI, and the same idea as tightening the OIDC role in the ECS project.

# Database and secrets
@ icon: 🗄️ · time: 60 min
Reuse your RDS module in the database subnets, then let the **External Secrets Operator** (ESO) copy the password from Secrets Manager into a Kubernetes Secret, so the password never touches Git or Helm values.

```mermaid
flowchart LR
  SM["Secrets Manager<br/>(RDS-managed password)"] -->|read via IRSA| ESO["External Secrets Operator"]
  ESO -->|creates + refreshes| KS["Secret {{app}}-db"] --> P["{{app}} pods<br/>env from secret"]
  P -->|5432| RDS[(RDS)]
```

## RDS, reachable from the nodes
```hcl file=infra-eks/database.tf
module "database" {
  source          = "../infra/modules/database"      # the module from your ECS project
  name            = "{{app}}-eks"
  db_name         = "{{app}}"
  db_username     = "{{app}}"
  db_subnet_group = module.vpc.database_subnet_group_name
  db_sg_id        = aws_security_group.db.id
  multi_az        = false
  deletion_protection = false
}

resource "aws_security_group" "db" {
  name   = "{{app}}-eks-db"
  vpc_id = module.vpc.vpc_id
}

resource "aws_vpc_security_group_ingress_rule" "db_from_nodes" {
  security_group_id            = aws_security_group.db.id
  referenced_security_group_id = module.eks.node_security_group_id
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
}
```
> 🔧 Pods use the **node's** security group by default. For per-pod rules, EKS supports *security groups for pods*, a good stretch goal.

## Install ESO and give it read access
Create an IRSA (or Pod Identity) role allowing `secretsmanager:GetSecretValue` on the RDS secret only, trusted by the `external-secrets:external-secrets` service account. Then install the chart:
$ helm upgrade --install external-secrets external-secrets --repo https://charts.external-secrets.io -n external-secrets --create-namespace --set serviceAccount.annotations."eks\.amazonaws\.com/role-arn"=arn:aws:iam::{{account}}:role/{{app}}-external-secrets
```output
Release "external-secrets" does not exist. Installing it now.
NAME: external-secrets
NAMESPACE: external-secrets
STATUS: deployed
```

## Sync the secret into the namespace
```yaml file=k8s/external-secret.yaml
apiVersion: external-secrets.io/v1        # older ESO releases use v1beta1
kind: ClusterSecretStore
metadata: { name: aws }
spec:
  provider:
    aws:
      service: SecretsManager
      region: {{region}}
      auth:
        jwt:
          serviceAccountRef: { name: external-secrets, namespace: external-secrets }
---
apiVersion: external-secrets.io/v1
kind: ExternalSecret
metadata: { name: {{app}}-db, namespace: {{app}} }
spec:
  refreshInterval: 1h
  secretStoreRef: { kind: ClusterSecretStore, name: aws }
  target: { name: {{app}}-db }
  dataFrom:
    - extract: { key: "<RDS master secret ARN or name>" }   # creates keys username + password
```
$ kubectl create namespace {{app}} && kubectl apply -f k8s/external-secret.yaml && kubectl get externalsecret -n {{app}}
```output
namespace/{{app}} created
clustersecretstore.external-secrets.io/aws created
externalsecret.external-secrets.io/{{app}}-db created
NAME        STORE   REFRESH INTERVAL   STATUS         READY
{{app}}-db  aws     1h                 SecretSynced   True
```
? Why use ESO instead of `kubectl create secret` with the password copied from the console?
- [ ] ESO encrypts Secrets better than Kubernetes
- [x] The password never passes through a person, a terminal history or Git, and rotations in Secrets Manager flow into the cluster automatically
- [ ] Kubernetes can't create Secrets by itself
- [ ] It's required by RDS
> AWS stays the source of truth, and the cluster keeps a synced copy.

# A Helm chart for your app
@ icon: ⎈ · time: 60 min
Package {{app}} as a chart: Deployment, Service, Ingress and HPA, with the image tag as a value.

```mermaid
flowchart LR
  V["values.yaml<br/>image.tag · host · replicas"] --> H{helm} --> D[Deployment] & S[Service] & I[Ingress] & A[HPA]
```

## Scaffold and set the values
$ helm create charts/{{app}}
```output
Creating charts/{{app}}
```
```yaml file=charts/{{app}}/values.yaml
image:
  repository: {{ecr}}
  tag: ""                          # set by the pipeline (commit SHA)
port: {{port}}
healthPath: {{health}}
host: {{fqdn}}
resources:
  requests: { cpu: 100m, memory: 256Mi }
  limits: { memory: 512Mi }
autoscaling: { minReplicas: 2, maxReplicas: 6, targetCPU: 60 }
```

## The Deployment template
```yaml file=charts/{{app}}/templates/deployment.yaml
spec:
  selector:
    matchLabels: { app: {{ .Release.Name }} }
  template:
    metadata:
      labels: { app: {{ .Release.Name }} }
    spec:
      containers:
        - name: app
          image: "{{ .Values.image.repository }}:{{ required "image.tag is required" .Values.image.tag }}"
          ports: [{ containerPort: {{ .Values.port }} }]
          envFrom:
            - secretRef: { name: {{ .Release.Name }}-db }     # username + password from ESO
          resources: {{- toYaml .Values.resources | nindent 12 }}
          readinessProbe: { httpGet: { path: {{ .Values.healthPath }}, port: {{ .Values.port }} } }
          livenessProbe:  { httpGet: { path: {{ .Values.healthPath }}, port: {{ .Values.port }} }, initialDelaySeconds: 15 }
          securityContext:
            runAsNonRoot: true
            allowPrivilegeEscalation: false
            capabilities: { drop: ["ALL"] }
```
Add `DB_HOST` and `DB_NAME` as plain `env` entries (the RDS endpoint isn't secret), or map the secret's keys to the names your app expects.

## Service, Ingress and HPA
```yaml file=charts/{{app}}/templates/hpa.yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata: { name: {{ .Release.Name }} }
spec:
  scaleTargetRef: { apiVersion: apps/v1, kind: Deployment, name: {{ .Release.Name }} }
  minReplicas: {{ .Values.autoscaling.minReplicas }}
  maxReplicas: {{ .Values.autoscaling.maxReplicas }}
  metrics:
    - type: Resource
      resource: { name: cpu, target: { type: Utilization, averageUtilization: {{ .Values.autoscaling.targetCPU }} } }
```
The Service maps port 80 → `{{ .Values.port }}`. The Ingress uses `ingressClassName: nginx`, the `cert-manager.io/cluster-issuer` annotation and a `tls` block for `{{ .Values.host }}`.
$ helm lint charts/{{app}} --set image.tag=test
```output
==> Linting charts/{{app}}
1 chart(s) linted, 0 chart(s) failed
```
? The HPA never scales, and `kubectl get hpa` shows `<unknown>/60%`. What's missing?
- [ ] A LoadBalancer Service
- [x] metrics-server (the HPA's CPU data source), and/or CPU **requests** on the container: utilisation is measured against requests
- [ ] A second node group
- [ ] An Ingress
> Install the metrics-server EKS add-on (or chart), and always set requests.

# Ingress, HTTPS and DNS
@ icon: 🔐 · time: 60 min
Install the add-ons that turn an Ingress into a live HTTPS site with no manual DNS: the **F5 NGINX Ingress Controller**, **cert-manager** and **ExternalDNS**, plus **metrics-server** for the HPA. The **EKS assignment** track covers each in depth, so here's the checklist.

```mermaid
flowchart LR
  ING["Ingress {{fqdn}}"] --> IC["NGINX controller<br/>(NLB)"]
  ING --> CM["cert-manager<br/>DNS-01 via IRSA"] --> TLS["Secret {{app}}-tls"]
  ING --> ED["ExternalDNS<br/>via IRSA"] --> R53["Route 53: {{fqdn}} → NLB"]
```

## Install the controllers
| Add-on | Chart | Notes |
|---|---|---|
| NGINX Ingress Controller | `oci://ghcr.io/nginx/charts/nginx-ingress` | Service type LoadBalancer, NLB annotation, IngressClass `nginx` |
| cert-manager | `jetstack/cert-manager` | `crds.enabled=true`, IRSA role for Route 53 TXT records |
| ExternalDNS | `external-dns/external-dns` (kubernetes-sigs) | `domainFilters=[{{domain}}]`, `policy=sync`, IRSA role |
| metrics-server | EKS add-on or `metrics-server/metrics-server` | needed by the HPA and `kubectl top` |

Install them with `helm_release` in an **addons** Terraform stack, pinning each chart version you tested.
$ kubectl get pods -A | grep -E "nginx-ingress|cert-manager|external-dns|metrics-server"
```output
nginx-ingress    nginx-ingress-controller-5c9d7b8f4-k2x9p   1/1   Running
cert-manager     cert-manager-7d9f8b6c5-q4w7r               1/1   Running
external-dns     external-dns-6b8c9d7f4-m3n5t               1/1   Running
kube-system      metrics-server-5f9b8c7d6-z8y2x             1/1   Running
```

## A ClusterIssuer for your domain
```yaml file=k8s/cluster-issuer.yaml
apiVersion: cert-manager.io/v1
kind: ClusterIssuer
metadata: { name: letsencrypt }
spec:
  acme:
    server: https://acme-staging-v02.api.letsencrypt.org/directory   # switch to prod when it works
    email: {{email}}
    privateKeySecretRef: { name: letsencrypt }
    solvers:
      - dns01: { route53: { region: {{region}} } }
        selector: { dnsZones: [{{domain}}] }
```
$ kubectl apply -f k8s/cluster-issuer.yaml
```output
clusterissuer.cert-manager.io/letsencrypt created
```
? ExternalDNS keeps creating records for `{{fqdn}}` but nothing else in your zone is touched. What makes that safe?
- [ ] Route 53 locks other records
- [x] `domainFilters` limits it to your zone, and its TXT ownership records mean it only changes or deletes records it created itself
- [ ] ExternalDNS is read-only
- [ ] The NLB owns the zone
> Ownership records, plus an IRSA role scoped to one hosted zone.

# Deploy with Helm and go live
@ icon: 🚀 · time: 30 min
Install the chart with your ECR image, and watch Kubernetes, cert-manager and ExternalDNS do the rest.

## Install the release
$ helm upgrade --install {{app}} charts/{{app}} -n {{app}} --set image.tag=$(git rev-parse HEAD) --wait --atomic --timeout 5m
```output
Release "{{app}}" does not exist. Installing it now.
NAME: {{app}}
NAMESPACE: {{app}}
STATUS: deployed
REVISION: 1
```
$ kubectl get pods,ingress,certificate -n {{app}}
```output
NAME                          READY   STATUS    RESTARTS   AGE
pod/{{app}}-7d9f8b6c5-a1b2c   1/1     Running   0          58s
pod/{{app}}-7d9f8b6c5-d3e4f   1/1     Running   0          58s
NAME                              CLASS   HOSTS       ADDRESS
ingress.networking.k8s.io/{{app}} nginx   {{fqdn}}    a1b2c3…elb.{{region}}.amazonaws.com
NAME                                    READY   SECRET
certificate.cert-manager.io/{{app}}-tls True    {{app}}-tls
```
$ curl -s -o /dev/null -w "%{http_code}\n" https://{{fqdn}}{{health}}
```output
200
```
🎉 **{{app}} is live on EKS at https://{{fqdn}}.**

## Watch it scale
Generate load (e.g. `hey -z 2m https://{{fqdn}}/` from your laptop) and watch the HPA react:
$ kubectl get hpa -n {{app}} -w
```output
NAME      REFERENCE            TARGETS   MINPODS   MAXPODS   REPLICAS
{{app}}   Deployment/{{app}}   12%/60%   2         6         2
{{app}}   Deployment/{{app}}   88%/60%   2         6         2
{{app}}   Deployment/{{app}}   88%/60%   2         6         3
{{app}}   Deployment/{{app}}   41%/60%   2         6         3
```
? What does `--atomic` do if the new pods never pass their readiness probe?
- [ ] Keeps them running and waits forever
- [x] Helm marks the release failed and rolls back to the previous revision automatically (on first install, it uninstalls it)
- [ ] Deletes the namespace
- [ ] Restarts the nodes
> The Helm equivalent of the ECS circuit breaker.

# Monitoring
@ icon: 📈 · time: 45 min
Install **kube-prometheus-stack** for Prometheus, Grafana and Alertmanager, build a dashboard for {{app}} and add one alert rule.

```mermaid
flowchart LR
  P["{{app}} pods"] & N[nodes] --> PR[(Prometheus)] --> G[Grafana] & AM["Alertmanager → {{email}}"]
```

## Install and log in
$ helm upgrade --install monitoring kube-prometheus-stack --repo https://prometheus-community.github.io/helm-charts -n monitoring --create-namespace
```output
Release "monitoring" does not exist. Installing it now.
STATUS: deployed
```
$ kubectl port-forward -n monitoring svc/monitoring-grafana 3000:80
```output
Forwarding from 127.0.0.1:3000 -> 3000
```
Log in with the password from the `monitoring-grafana` Secret, then build panels for **{{app}}**: running pods, restarts, CPU and memory vs requests, and the HPA's replica count.

## Alert on crash-looping pods
```yaml file=k8s/alerts.yaml
apiVersion: monitoring.coreos.com/v1
kind: PrometheusRule
metadata:
  name: {{app}}-alerts
  namespace: monitoring
  labels: { release: monitoring }        # so the stack picks it up
spec:
  groups:
    - name: {{app}}
      rules:
        - alert: AppPodRestarting
          expr: increase(kube_pod_container_status_restarts_total{namespace="{{app}}"}[15m]) > 3
          for: 5m
          labels: { severity: warning }
          annotations: { summary: "{{app}} pods are restarting repeatedly" }
```
Configure Alertmanager's email (or Slack) receiver in the chart values to actually get notified.
? Why does the PrometheusRule carry the label `release: monitoring`?
- [ ] Kubernetes requires a release label
- [x] kube-prometheus-stack's Prometheus only loads rules whose labels match its rule selector, which by default is the release name
- [ ] It sets the alert severity
- [ ] Grafana needs it
> A classic "my alert never fires" cause.

# Pipeline: build once, deploy with Helm
@ icon: 🔁 · time: 45 min
Reuse your ECS project's **CI** workflow (tests, Checkov, Trivy, push to ECR by SHA). Add a deploy workflow that runs Helm against EKS, using the namespace-scoped access entry.

```mermaid
flowchart LR
  CI["CI: test · scan · push :sha"] --> D["deploy-eks: update-kubeconfig"] --> H["helm upgrade --install --atomic"] --> C{"curl {{health}}"}
```

## The deploy workflow
```yaml file=.github/workflows/deploy-eks.yml
name: Deploy to EKS
on:
  workflow_run: { workflows: ["CI"], types: [completed], branches: [main] }
  workflow_dispatch:
    inputs: { image_tag: { description: "SHA to deploy", required: true } }
permissions: { id-token: write, contents: read }
concurrency: { group: eks-deploy, cancel-in-progress: false }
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
      - uses: azure/setup-helm@v4
      - run: aws eks update-kubeconfig --region {{region}} --name {{app}}
      - run: helm lint charts/{{app}} --set image.tag="$TAG"
      - run: helm upgrade --install {{app}} charts/{{app}} -n {{app}} --set image.tag="$TAG" --wait --atomic --timeout 5m
      - run: |
          code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 15 https://{{fqdn}}{{health}})
          [ "$code" = "200" ] || { echo "Health check failed: $code"; exit 1; }
```
> 🔧 Optional: swap the last two steps for **Argo CD**. The pipeline commits `image.tag` to Git, and Argo CD syncs it (see the EKS assignment track).

## Roll back
$ helm rollback {{app}} -n {{app}}
```output
Rollback was a success! Happy Helming!
```
? The deploy step fails with "User cannot get resource deployments in namespace kube-system". Why?
- [ ] The cluster is down
- [x] The CI access entry only grants edit in the `{{app}}` namespace, and something (often a chart or a wrong `-n`) is trying to touch another namespace
- [ ] Helm needs admin
- [ ] The image is missing
> The namespace scoping is working as designed. Fix the target, not the permission.

# Compare and document
@ icon: 📐 · time: 45 min
Having run the **same app** on ECS and EKS is a rare and strong portfolio story. Write it up.

```mermaid
flowchart LR
  APP["{{app}} image"] --> ECS["ECS Fargate<br/>ALB · ACM · task def"]
  APP --> EKS["EKS<br/>NGINX · cert-manager · Helm"]
  ECS & EKS --> CMP["README: cost · complexity · when to pick each"]
```

## The comparison table
Fill this in from your own experience and the AWS bill:

| | ECS (Fargate) | EKS |
|---|---|---|
| Monthly cost (as built) | £… | £… |
| Lines of Terraform / YAML | … | … |
| Time to first deploy | … | … |
| Moving parts you operate | ALB, ECS service | control plane add-ons, ingress, cert-manager, ExternalDNS, ESO, metrics-server |
| Portability | AWS only | any Kubernetes |
| When I'd choose it | one or a few services on AWS | many services, platform team, Kubernetes ecosystem |

## Diagrams and README
- the **EKS request flow** and **delivery flow** diagrams, next to your ECS ones
- why the **F5 NGINX** controller (community ingress-nginx is retired)
- how secrets flow: Secrets Manager → ESO → Secret → pod
- how to deploy, roll back and destroy

# Clean up, inside out
@ icon: 🧹 · time: 30 min
Kubernetes created AWS resources Terraform doesn't know about: the **NLB**, the **Route 53 records**, and any **EBS volumes**. Remove them **from inside the cluster first**, or `terraform destroy` will hang on the VPC.

```mermaid
flowchart LR
  A["helm uninstall {{app}}<br/>(Ingress → DNS record goes)"] --> B["helm uninstall add-ons<br/>(NLB goes)"] --> C["terraform destroy"] --> D["check LBs · EBS · Route 53"]
```

## Remove releases, then infrastructure
$ helm uninstall {{app}} -n {{app}} && helm uninstall nginx-ingress -n nginx-ingress
```output
release "{{app}}" uninstalled
release "nginx-ingress" uninstalled
```
Uninstall the other add-ons (or destroy the addons stack), then:
$ cd infra-eks && terraform destroy
```output
Plan: 0 to add, 0 to change, 66 to destroy.
module.eks.aws_eks_cluster.this[0]: Destruction complete after 6m2s
Destroy complete! Resources: 66 destroyed.
```
$ aws elbv2 describe-load-balancers --region {{region}} --query "LoadBalancers[].LoadBalancerName"
```output
[]
```
? You destroyed the cluster first and the VPC deletion is stuck. What do you do?
- [ ] Wait: it always finishes eventually
- [x] Find and delete the orphaned NLB (and its security groups or ENIs) in the console, then re-run `terraform destroy`
- [ ] Delete the state file
- [ ] Recreate the cluster
> Next time: uninstall what Kubernetes created before destroying what Terraform created.
