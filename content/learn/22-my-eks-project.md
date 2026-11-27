---
id: my-eks-project
title: My EKS project: Memos on EKS
level: Advanced
icon: 🧭
topic: Kubernetes
summary: My real EKS-memos-deployment project in 57 bite-size cards: the pitch, DNS, Terraform, IRSA and Helm, HTTPS on autopilot, the bugs I fixed, GitOps, CI and the interview answers.
---

## The big picture

### The 30-second pitch
**Memos on AWS EKS.** Terraform builds the VPC, the cluster and the add-ons. **NGINX** takes the traffic, **cert-manager** gets HTTPS, **ExternalDNS** makes the DNS record, **Argo CD** deploys from GitHub, and **CI** scans every push.

> 🔧 Repo: **EnamulRahman/EKS-memos-deployment** · live at **app.lab.myegh.com** while the cluster runs. The full rebuild is the **☸️ My EKS project** track in the Lab tab.

### One request's journey
```mermaid
flowchart LR
  B([browser]) --> R[Route 53] --> N[NLB] --> G["NGINX<br/>HTTPS"] --> S["Service :80"] --> P["Memos pod :5230"]
```
Route 53 gives the NLB's address; the NLB passes TCP to a node; kube-proxy gets it to NGINX; NGINX ends HTTPS, matches the host, and forwards to the Service, then the pod.

### One deployment's journey
```mermaid
flowchart LR
  E["edit k8s/"] --> C["git commit<br/>(pre-commit)"] --> P["git push<br/>(CI)"] --> A["Argo CD syncs"] --> N[new pods]
```
No kubectl in the loop: Git is the source of truth.

### Who builds what
| Tool | Builds |
|---|---|
| **Terraform** | VPC, EKS, IAM, Helm add-ons |
| **Argo CD** | Memos + ClusterIssuer (`k8s/`) |
| **pre-commit + CI** | checks |
| **Makefile** | daily commands |

### Check
? In my project, what does Terraform build, and what does Argo CD deploy?
- [x] Terraform: the VPC, EKS, IAM and Helm add-ons. Argo CD: Memos and the ClusterIssuer from `k8s/`
- [ ] Terraform: everything, including Memos. Argo CD only shows a dashboard
- [ ] Argo CD builds the cluster; Terraform deploys the apps
- [ ] GitHub Actions runs kubectl for everything
> Platform with Terraform, apps with GitOps.

? What's the order of a request?
- [ ] NGINX → Route 53 → NLB → pod
- [x] Route 53 → NLB → NGINX (HTTPS) → Service :80 → Memos pod :5230
- [ ] NLB → Route 53 → Service → NGINX → pod
- [ ] Route 53 → Service → NGINX → NLB → pod
> DNS first, then the load balancer, then NGINX ends HTTPS and routes to the Service.

## Accounts and DNS

### Root vs IAM user
**Root** controls billing and can close the account. Use an **IAM user** (`eks-admin`) so leaked keys can simply be deleted.

### Who am I?
`aws sts get-caller-identity` shows which user and account your keys belong to. **Run it before Terraform.**

### "Command not recognized" after install
The open terminal has an **old copy of PATH**. Refresh PATH or open a new terminal.

### Registrar vs DNS host
**Fasthosts** = where I own `myegh.com`. **Route 53** = where its records live.

### DNS delegation
NS records in `myegh.com` point `lab.myegh.com` to its own zone.
```mermaid
flowchart LR
  A["myegh.com zone"] -->|4 NS records| B["lab.myegh.com zone"]
```

### Why a separate lab zone
cert-manager and ExternalDNS can only edit `lab.myegh.com`, so they **can't break the main domain**. Least privilege.

### Caching
A DNS server can keep an old answer **until its TTL runs out**. My router said "doesn't exist"; Google (8.8.8.8) gave the right answer.

### Check
? One DNS server says a name doesn't exist, another finds it. Most likely?
- [ ] The record is broken
- [x] Caching: the first server is still holding an old answer until its TTL expires
- [ ] Route 53 is down
- [ ] The NS records are wrong
> Ask the authoritative nameserver (or 8.8.8.8) to bypass a stale cache.

? Why use an IAM user rather than root keys on the laptop?
- [ ] Root can't run Terraform
- [x] Root controls billing and can close the account; an IAM user's leaked keys can just be deleted
- [ ] IAM users are free and root isn't
- [ ] Root keys don't work with EKS
> And delete the root access keys once the IAM user works.

## Terraform

### Terraform state
Terraform's **record of what it built**. Stored in S3: safe, versioned, shared, locked.
```hcl
backend "s3" { use_lockfile = true }
```

### plan vs apply
`plan` **shows** the changes. `apply` **makes** them.

### Run Terraform from terraform/
Terraform only reads `.tf` files in the **current folder**. Wrong folder = "undeclared local value".

### Module
**Reusable, pre-written Terraform code.** I used the community VPC and EKS modules instead of writing every resource.

### Private subnets + NAT
Nodes **can't be reached** from the internet, but **can reach out** through NAT to pull images.

### Subnet tags
`kubernetes.io/role/elb` tells Kubernetes **where to put public load balancers** (`internal-elb` for internal ones).

### Single NAT trade-off
**Cheaper, but a single point of failure.** Production: one NAT per AZ.

### Drift
Real AWS differs from the code (e.g. a console edit). `terraform plan` **shows it**.

### Check
? Why `use_lockfile = true` in the S3 backend?
- [ ] It encrypts the state
- [x] It locks the state while a run is in progress, so two applies can't corrupt it (no DynamoDB needed from Terraform 1.10)
- [ ] It stops anyone reading the bucket
- [ ] It makes plan faster
> Versioning is the other half: restore an older state copy if one gets lost or broken.

? "Undeclared local value" when running terraform plan. Most likely cause in my project?
- [ ] A typo in locals.tf
- [x] Running Terraform from the repo root instead of `terraform/`, so it can't see locals.tf
- [ ] The S3 bucket doesn't exist
- [ ] The module version is too new
> Or use `terraform -chdir=terraform`, which is what my Makefile does.

## My cluster

### Cluster, node, pod
```text
Cluster = whole system
Node    = server (EC2)
Pod     = running app
```

### Namespace
A **folder** in the cluster grouping related things: `cert-manager`, `memos`, `argocd`.

### kubeconfig
`aws eks update-kubeconfig` saves the cluster **address, certificate and login** so kubectl can connect. Rerun it after every rebuild.

### System pods
`aws-node` = pod IPs. `coredns` = DNS in the cluster. `kube-proxy` = routes traffic to pods.

### Check
? After a full destroy and rebuild, kubectl can't connect. Why?
- [ ] kubectl needs reinstalling
- [x] The new cluster has a new address and certificate, so rerun `aws eks update-kubeconfig`
- [ ] The IAM user was deleted
- [ ] CoreDNS is still starting
> kubeconfig holds the old cluster's details.

## IRSA and Helm

### IRSA in one line
IRSA gives ExternalDNS and cert-manager **permission to edit Route 53, with no stored keys**.

### IRSA under the hood
```mermaid
flowchart LR
  R["IAM role trusts<br/>OIDC + service account"] --> T["pod gets a<br/>signed token"] --> C["swaps it for temporary<br/>AWS credentials (STS)"]
```
Wrong namespace or service account = no access.

### Helm chart
A **package of Kubernetes templates** for one app. Helm fills it with your values and installs it.

### Where my charts live
```text
helm.tf      = which charts + where from
helm/*.yaml  = my settings
terraform apply -> download -> fill -> install
```
**No templates in my repo.** I use public charts, maintained by their projects.

### Chart, values, release
**Chart** = templates. **Values** = my settings. **Release** = one installed copy.

### Check
? "You don't have any Helm templates in your repo?" What's the answer?
- [ ] They're generated by Argo CD
- [x] I use public charts. helm.tf says which charts and where from; helm/*.yaml holds my values; terraform apply downloads, fills and installs them
- [ ] They're hidden in .terraform/
- [ ] I copied them into the cluster by hand
> I'd write my own chart for my own app, e.g. to package Memos.

? Why read the IRSA role ARN from Terraform (`module.cert_manager_irsa.arn`) instead of pasting it?
- [ ] ARNs can't be typed
- [x] No hard-coding: it stays correct if the role is recreated, and works in any account
- [ ] Helm rejects pasted ARNs
- [ ] It makes the plan shorter
> The `set` block writes it onto the chart's service account annotation.

## HTTPS and DNS on autopilot

### ExternalDNS
Makes `app.lab.myegh.com` **point to the load balancer**. Checks every minute.

### cert-manager
**Proves ownership** to Let's Encrypt with a TXT record, then gets the HTTPS certificate. Renews before the 90 days run out.

### All together
```mermaid
flowchart LR
  I[IRSA] --> E[ExternalDNS] -->|A record| W[name works]
  I --> C[cert-manager] -->|TXT proof| Z[certificate]
```

### NLB vs ALB
**NLB** = layer 4, just passes traffic. **NGINX** does the layer 7 routing + HTTPS. No extra controller needed.

### One NGINX pod, two nodes
The NLB sends to every node's **NodePort**; **kube-proxy** forwards to the pod wherever it runs. For HA, run 2+ replicas.

### depends_on
Forces an order Terraform **can't work out from references**: install the charts after admin access exists.

### ClusterIssuer
Tells cert-manager **where** to get certificates (Let's Encrypt) and **how** to prove ownership (Route 53), for every namespace.

### How names link
```text
Ingress -> Service memos -> pods with label app: memos
Ingress annotation -> ClusterIssuer letsencrypt-prod
tls secretName -> memos-tls
```

### Service vs Ingress
**Service** = stable internal address. **Ingress** = outside hostname mapped to a Service.

### Check
? Why DNS-01 rather than HTTP-01 for the certificate?
- [ ] HTTP-01 isn't supported by Let's Encrypt
- [x] DNS-01 proves ownership through a TXT record, works before the site is reachable and supports wildcards, and I already had Route 53 + IRSA
- [ ] DNS-01 certificates last longer
- [ ] HTTP-01 needs an ALB
> cert-manager writes `_acme-challenge.app.lab.myegh.com`; Let's Encrypt checks it, then issues.

? Charts failed with "forbidden" on a fresh build. Fix?
- [ ] Give Helm its own IAM user
- [x] `depends_on = [module.eks]`, so the charts install after the cluster and admin access exist
- [ ] Install the charts by hand first
- [ ] Use a newer Helm provider
> Terraform couldn't see that dependency from references alone.

## Bugs I fixed

### Bug: certificate NXDOMAIN
```text
Name looked up before ExternalDNS created it
-> "doesn't exist" cached -> certificate failed
```
**Fix:** DNS first, certificate second. SOA negative TTL lowered to 60 s.

### Bug: 502 Bad Gateway
```text
Service "memos" -> Kubernetes injects MEMOS_PORT=tcp://...
-> Memos runs on port 0 -> NGINX gets no answer
```
**Fix:** `enableServiceLinks: false` + `MEMOS_PORT: "5230"`.

### 502 vs 503 vs 504
**502** = no valid answer. **503** = no healthy backend. **504** = backend too slow.

### Known gap
**No persistent storage:** notes are lost on restart. Fix: a PVC on EBS.

### Check
? How did I find the 502's cause?
- [ ] By recreating the NLB
- [x] Endpoints existed, so the Service link was fine; the pod logs said "running on port 0"
- [ ] By reading the certificate events
- [ ] By scaling to 2 replicas
> A Service named `memos` makes Kubernetes inject `MEMOS_PORT=tcp://…`, which clashed with Memos' own setting.

? What happens to the notes if the Memos pod restarts today?
- [ ] They're kept on the node
- [x] They're lost: SQLite lives inside the container and there's no persistent volume
- [ ] Argo CD restores them from Git
- [ ] They're backed up to S3 automatically
> Fix: EBS CSI driver + PVC. And 2 replicas would mean 2 separate databases.

## GitOps and automation

### Argo CD
Watches `k8s/` in GitHub and **keeps the cluster matching it**. Deploy with `git push`.

### prune and selfHeal
`prune` = delete what's removed from Git. `selfHeal` = undo manual changes.

### Rollback with GitOps
`git revert` and push. Argo CD syncs back.

### Push vs pull deploy
**Push** = CI runs kubectl and needs cluster access. **Pull** = Argo CD pulls from Git, so CI never holds cluster credentials.

### Makefile
```text
make apply    build + connect + deploy
make destroy  safe order + cost check
make check    nothing running?
```

### Safe destroy order
```mermaid
flowchart LR
  A[Argo CD app] --> M[Memos] --> N["NGINX<br/>(load balancer)"] --> E[everything else]
```

### pre-commit
Runs checks on every `git commit`. A **fixer** changing files blocks the commit: add and commit again.

### GitHub Actions
The same checks in the cloud on every push: **fmt, validate, Checkov, Trivy**.

### Checkov vs Trivy
**Checkov** = insecure settings in my code. **Trivy** = known vulnerabilities in the image.

### init -backend=false
CI only checks code, so it needs **no state and no AWS keys**.

### soft-fail
Checkov **reports without failing** while learning. Production: hard fail.

### Check
? You delete the Memos Deployment and it comes straight back. Why?
- [x] Argo CD's selfHeal restores Git's version; delete the Argo CD Application first
- [ ] prune is off
- [ ] Kubernetes caches deleted objects
- [ ] The Makefile reapplies it
> Which is exactly why `make destroy` deletes the Application first.

? Checkov vs Trivy in my pipeline?
- [ ] Both scan the image
- [x] Checkov scans Terraform and YAML for insecure settings; Trivy scans the Memos image for known CVEs
- [ ] Checkov formats code; Trivy validates it
- [ ] Trivy scans Terraform; Checkov scans images
> Scan third-party images too: you still run their code.

## Interview wrap-up

### Production improvements
Private API endpoint, least-privilege IAM, 2+ NGINX replicas, a NAT per AZ, persistent storage, OIDC for CI.

### EKS vs ECS
**ECS** = simpler, AWS-only. **EKS** = Kubernetes: portable, big ecosystem (Helm, Argo CD, cert-manager), more moving parts.

> 🔧 I've built both: Memos on ECS Fargate, and Memos on EKS.

### Debugging order
```mermaid
flowchart LR
  D[DNS] --> C[certificate] --> N[NGINX] --> E[endpoints] --> L[pod logs]
```
Follow the request path and stop at the first broken layer.

### Biggest lesson
**Order matters:** DNS before certificates, admin access before Helm, NGINX before the VPC on destroy.

### Cost
About **£6–7 a day** running. `make destroy` after every session. Left: S3 + 2 zones, about $1 a month.

### Check
? "What was the hardest problem?" Best answer from this project?
- [ ] Installing Helm on Windows
- [x] The certificate NXDOMAIN failure: DNS negative caching. I debugged it through the challenge status and authoritative DNS, and fixed the order: DNS first, certificate second
- [ ] Choosing a Kubernetes version
- [ ] Writing the README
> Name the symptom, how you investigated, the root cause and the fix.

? "How would you scale this?"
- [ ] Set replicas: 10 now
- [x] Shared storage or a real database first, then more replicas and an HPA for pods, with Cluster Autoscaler or Karpenter for nodes
- [ ] Bigger nodes only
- [ ] A second cluster
> SQLite in each pod is the blocker; fix state before scaling.
