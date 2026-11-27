---
id: my-eks
title: My EKS project
icon: ☸️
summary: My EKS-memos-deployment project, step by step: Terraform builds the VPC, the EKS cluster and the add-ons; NGINX, cert-manager and ExternalDNS serve Memos over HTTPS at app.lab.myegh.com; Argo CD deploys from GitHub; pre-commit and GitHub Actions check every change.
---

# The project in three journeys
@ icon: 🗺️ · time: 15 min
This track is **my EKS-memos-deployment project**, rebuilt step by step with my real code, my real bugs and how I fixed them. Repo: **[EnamulRahman/EKS-memos-deployment](https://github.com/EnamulRahman/EKS-memos-deployment)**. Live (while the cluster runs): **https://app.lab.myegh.com**.

```mermaid caption="Request path (left to right) and the helpers that set it up"
flowchart LR
  U([browser]) --> R53["Route 53<br/>lab.myegh.com"] --> NLB["NLB<br/>public subnets"] --> NG["NGINX Ingress<br/>HTTPS ends here"] --> SVC["Service memos :80"] --> P["Memos pod :5230<br/>private subnets"]
  ED[ExternalDNS] -->|A record| R53
  CM[cert-manager] -->|TXT proof| R53
  CM --> LE[Let's Encrypt]
  GH["GitHub k8s/"] --> AR[Argo CD] -->|syncs| SVC
```

> ⚠️ **Cost:** about **£6–7 a day** while it runs (EKS control plane, 2 × t3.large, NAT gateway, NLB). Run `make destroy` at the end of **every** session. Left running afterwards: the S3 state bucket and 2 hosted zones, about $1 a month.

## The 30-second pitch
Learn this first. Most interview questions zoom in on part of it.

> I deployed the Memos app on AWS EKS. **Terraform** builds the network, the cluster and the add-ons. **NGINX Ingress** takes the traffic, **cert-manager** gets free HTTPS certificates from Let's Encrypt, and **ExternalDNS** creates the DNS record, both using **IRSA** so no AWS keys are stored. **Argo CD** deploys the app from GitHub, and every push runs Terraform checks, **Checkov** and **Trivy** in GitHub Actions.

## The journey of one request
1. You type **https://app.lab.myegh.com**
2. **Route 53** answers "that name is this load balancer" (record made by ExternalDNS)
3. The **Network Load Balancer** (public subnet) passes the TCP traffic to a node
4. **kube-proxy** forwards it to the NGINX Ingress pod
5. **NGINX** ends HTTPS with the `memos-tls` certificate (made by cert-manager)
6. NGINX reads the hostname and matches the Ingress rule
7. It sends to the **memos Service** (port 80) → **Memos pod** (port 5230) in a private subnet
8. The response goes back the same way

## The journey of one deployment
1. Edit `k8s/memos.yaml` (e.g. new image tag or replicas)
2. `git commit` → **pre-commit** checks run on the laptop
3. `git push` → **GitHub Actions**: fmt, validate, Checkov, Trivy
4. **Argo CD** sees GitHub differs from the cluster (checks every ~3 min)
5. Argo CD applies the change → Kubernetes rolls out new pods
6. If an Ingress host is new: ExternalDNS adds DNS, cert-manager gets a certificate

## Who builds what
| Layer | Built by | Files |
|---|---|---|
| AWS network, cluster, IAM | Terraform | `terraform/*.tf` |
| Add-ons (NGINX, cert-manager, ExternalDNS, Argo CD) | Terraform + Helm | `terraform/helm.tf`, `helm/*.yaml` |
| App (Memos) + ClusterIssuer | Argo CD | `k8s/*.yaml`, `argocd/memos-app.yaml` |
| Checks | pre-commit, GitHub Actions | `.pre-commit-config.yaml`, `.github/workflows/ci.yml` |
| Daily commands | Makefile | `Makefile`, `check-costs.ps1` |

```text
EKS-memos-deployment/
├── terraform/   backend.tf, locals.tf, vpc.tf, eks.tf, irsa.tf, helm.tf
├── helm/        nginx-ingress.yaml, cert-manager.yaml, external-dns.yaml, argocd.yaml
├── k8s/         cluster-issuer.yaml, memos.yaml
├── argocd/      memos-app.yaml
├── .github/workflows/ci.yml
├── .pre-commit-config.yaml
├── Makefile
├── check-costs.ps1
└── README.md
```
? In my project, which tool deploys the Memos app itself?
- [ ] Terraform, through a helm_release
- [x] Argo CD, from the k8s/ folder in GitHub
- [ ] GitHub Actions, with kubectl apply
- [ ] The Makefile, with kubectl apply on every run
> Terraform builds the platform (VPC, EKS, add-ons). Argo CD deploys the apps from `k8s/`. That split is a favourite interview question.

# Workbench and IAM user
@ icon: 🧰 · time: 30 min
**Install the tools on the home laptop and swap the root keys for an IAM user, so the laptop talks to AWS safely.**

```mermaid
flowchart LR
  W["work laptop<br/>(locked down)"] -->|remote desktop| H["home laptop<br/>Terraform · AWS CLI · kubectl · Helm"] -->|"eks-admin keys<br/>(not root)"| AWS[(AWS)]
```

## Check the tools
$ terraform -version
```output
Terraform v1.1x.x   (1.10+ needed for S3 native locking)
on windows_amd64
```
$ kubectl version --client
```output
Client Version: v1.37.x
```
I installed the AWS CLI with its MSI and Helm with `winget install Helm.Helm`.
> 🐛 **"aws is not recognized" right after installing.** The open terminal had an old copy of PATH. Open a new terminal, or reload PATH in PowerShell:
> `$env:Path = [Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [Environment]::GetEnvironmentVariable("Path","User")`

## Swap root for an IAM user
Create IAM user **eks-admin** (AdministratorAccess for the lab) with an access key, then:
$ aws configure
```output
AWS Access Key ID [None]: AKIA…            (eks-admin's key)
AWS Secret Access Key [None]: ****
Default region name [None]: eu-west-2
Default output format [None]: json
```
$ aws sts get-caller-identity
```output
{
    "UserId": "AIDA…",
    "Account": "<account-id>",
    "Arn": "arn:aws:iam::<account-id>:user/eks-admin"
}
```
Before this it said `…:root`, the master key. Then **delete the root access keys**.
? Why use an IAM user instead of the root user's keys?
- [ ] IAM users get a discount
- [x] Root controls billing and can close the account; an IAM user's leaked keys can simply be deleted
- [ ] Terraform can't use root keys
- [ ] Root keys expire every day
> And run `aws sts get-caller-identity` before Terraform, so you never build in the wrong account. In production, scope eks-admin down (least privilege) or use SSO with temporary keys.

# DNS for lab.myegh.com
@ icon: 🌐 · time: 20 min
**Give the project its own DNS zone, `lab.myegh.com`, so cert-manager and ExternalDNS can only edit that zone and never the main domain.**

```mermaid
flowchart TB
  F["Fasthosts (registrar)<br/>you own myegh.com"] --> Z1["Route 53: myegh.com zone"]
  Z1 -->|"4 NS records:<br/>lab is handled over there"| Z2["Route 53: lab.myegh.com zone<br/>the only zone the robots can edit"]
```

## Check the zones and the delegation
$ aws route53 list-hosted-zones --query "HostedZones[].[Name,Id]" --output table
```output
|  lab.myegh.com.  |  /hostedzone/Z0…  |   <- project zone
|  myegh.com.      |  /hostedzone/Z0…  |   <- main zone (Memos ECS project)
```
$ nslookup -type=NS lab.myegh.com 8.8.8.8
```output
lab.myegh.com   nameserver = ns-888.awsdns-47.net
lab.myegh.com   nameserver = ns-2029.awsdns-61.co.uk
lab.myegh.com   nameserver = ns-1345.awsdns-40.org
lab.myegh.com   nameserver = ns-349.awsdns-43.com
```
These four must match what the zone itself lists:
$ aws route53 get-hosted-zone --id $(aws route53 list-hosted-zones-by-name --dns-name lab.myegh.com --query "HostedZones[0].Id" --output text) --query "DelegationSet.NameServers"
```output
[ "ns-888.awsdns-47.net", "ns-2029.awsdns-61.co.uk", "ns-1345.awsdns-40.org", "ns-349.awsdns-43.com" ]
```
A lookup of `app.lab.myegh.com` goes: root `.` → `.com` → myegh.com zone ("lab is at ns-888…") → lab.myegh.com zone ("app = the NLB").
> 🐛 **My home router said "Non-existent domain".** It had cached an old answer until its TTL ran out. Asking Google (`8.8.8.8`) directly gave the right one.

Then create and clone the repo **EKS-memos-deployment**.
? Why give the project its own `lab.myegh.com` zone?
- [ ] Route 53 needs one zone per cluster
- [x] cert-manager and ExternalDNS only get permission for that zone, so a mistake can't break the main domain
- [ ] Let's Encrypt only works on subdomains
- [ ] It's cheaper than adding records to myegh.com
> Least privilege. The registrar (Fasthosts) is where you own the domain; Route 53 is where its records live. NS records in the parent zone delegate `lab` to its own zone.

# Terraform builds the VPC and EKS
@ icon: 🏗️ · time: 60 min
**Terraform code describes the network and the cluster; `terraform apply` builds them in AWS, and the state file records what exists.**

```mermaid
flowchart TB
  subgraph VPC["VPC 10.0.0.0/16 · eu-west-2 · 3 AZs"]
    subgraph PUB["public subnets ×3"]
      NLB[load balancer] & NAT[NAT gateway]
    end
    subgraph PRIV["private subnets ×3"]
      N1[node] & N2[node]
    end
  end
  N1 & N2 -.outbound only.-> NAT --> I([internet: pull images])
```

## State in S3: backend.tf
Create the S3 bucket **by hand first** with versioning on (Terraform can't store its state in a bucket it hasn't built yet: chicken and egg).
```hcl file=terraform/backend.tf
terraform {
  required_version = ">= 1.10"                     # S3 native locking needs 1.10+

  backend "s3" {
    bucket       = "eks-memos-tfstate-<account-id>"  # created by hand first
    key          = "eks-lab/terraform.tfstate"       # path of the state file in the bucket
    region       = "eu-west-2"
    encrypt      = true                              # state encrypted at rest
    use_lockfile = true                              # lock while running, no DynamoDB
  }

  required_providers {
    aws  = { source = "hashicorp/aws", version = "~> 6.0" }   # any 6.x
    helm = { source = "hashicorp/helm", version = "~> 3.0" }
  }
}

provider "aws" {
  region = "eu-west-2"                               # everything is built in London
}
```
> 🐛 **Two `required_providers` blocks.** I'd pasted a second one. Terraform wants one block holding both providers.

## Shared values: locals.tf
```hcl file=terraform/locals.tf
locals {
  name   = "eks-lab"            # used for the VPC and cluster names
  region = "eu-west-2"
  domain = "lab.myegh.com"      # irsa.tf uses it to find the hosted zone

  tags = {                      # added to every resource: find and cost them
    Environment = "sandbox"
    Project     = "EKS-memos-deployment"
    Owner       = "Enamul"
  }
}
```

## The network: vpc.tf
```hcl file=terraform/vpc.tf
module "vpc" {
  source  = "terraform-aws-modules/vpc/aws"         # community module, ~20 resources inside
  version = "~> 6.0"

  name = local.name                                 # "eks-lab"
  cidr = "10.0.0.0/16"                              # 65,536 IPs

  azs             = ["${local.region}a", "${local.region}b", "${local.region}c"]
  private_subnets = ["10.0.1.0/24", "10.0.2.0/24", "10.0.3.0/24"]   # nodes
  public_subnets  = ["10.0.4.0/24", "10.0.5.0/24", "10.0.6.0/24"]   # NLB, NAT

  enable_nat_gateway   = true                       # private -> internet (outbound only)
  single_nat_gateway   = true                       # one NAT: cheaper, single point of failure
  enable_dns_hostnames = true                       # EKS requires it

  public_subnet_tags  = { "kubernetes.io/role/elb" = 1 }            # internet-facing LBs here
  private_subnet_tags = { "kubernetes.io/role/internal-elb" = 1 }   # internal LBs here

  tags = local.tags
}
```

## The cluster: eks.tf
```hcl file=terraform/eks.tf
module "eks" {
  source  = "terraform-aws-modules/eks/aws"
  version = "~> 21.0"                               # v21 renamed cluster_name -> name etc.

  name               = local.name
  kubernetes_version = "1.37"                       # the video's 1.23 is retired

  endpoint_public_access                   = true   # kubectl from the laptop
  enable_cluster_creator_admin_permissions = true   # eks-admin becomes cluster admin
  enable_irsa                              = true   # creates the OIDC provider for IRSA

  vpc_id     = module.vpc.vpc_id                    # output of vpc.tf -> VPC is built first
  subnet_ids = module.vpc.private_subnets           # nodes in private subnets

  addons = {
    coredns    = {}                                 # DNS inside the cluster
    kube-proxy = {}                                 # routes traffic to pods
    vpc-cni    = { before_compute = true }          # pod IPs; installed before nodes start
  }

  eks_managed_node_groups = {
    default = {
      ami_type       = "AL2023_x86_64_STANDARD"    # Amazon Linux 2023
      instance_types = ["t3.large"]                # 2 vCPU, 8 GB
      min_size       = 1
      max_size       = 3
      desired_size   = 2
    }
  }

  tags = local.tags
}
```
How the files connect: `locals.tf` holds values, `vpc.tf` and `eks.tf` read them, and `eks.tf` reads the VPC's outputs (`module.vpc.vpc_id`, `module.vpc.private_subnets`). Terraform works out the build order from those references.

## Init, plan, apply
Run Terraform **from `terraform/`**: it only reads `.tf` files in the current folder.
$ cd terraform && terraform init
```output
Initializing the backend...
Successfully configured the backend "s3"!
Initializing modules...
Terraform has been successfully initialized!
```
$ terraform validate && terraform plan
```output
Success! The configuration is valid.
Plan: 62 to add, 0 to change, 0 to destroy.
```
$ terraform apply
```output
module.eks.aws_eks_cluster.this[0]: Creation complete after 9m14s
Apply complete! Resources: 62 added, 0 changed, 0 destroyed.
```
Build order (about 15 minutes): VPC, subnets, gateways and NAT → IAM roles and a KMS key → EKS control plane (8–10 min) → OIDC provider and eks-admin's access entry → vpc-cni → node group → coredns, kube-proxy.
> 🐛 **"Undeclared local value"**: I ran Terraform from the repo root instead of `terraform/`.

? Two people run `terraform apply` at the same time. What stops them corrupting the state?
- [ ] S3 versioning
- [x] The lock file (`use_lockfile = true`) blocks the second run until the first finishes
- [ ] `encrypt = true`
- [ ] The module version pin
> Versioning is the other safety net: if state is ever lost or broken, restore an older copy (otherwise `terraform import`). `plan` also shows **drift**, like a console edit.

# Connect with kubectl
@ icon: 🔌 · time: 10 min
**`aws eks update-kubeconfig` saves the cluster's address and login on the laptop, so kubectl can talk to it.**

```mermaid
flowchart LR
  K[kubectl] -->|reads| C["kubeconfig<br/>address · certificate · login"] -->|"aws eks get-token<br/>(eks-admin keys)"| API["EKS API<br/>(control plane, run by AWS)"] --> N1["node 1"] & N2["node 2"]
```

## Write the kubeconfig
$ aws eks update-kubeconfig --region eu-west-2 --name eks-lab
```output
Added new context arn:aws:eks:eu-west-2:<account-id>:cluster/eks-lab to ~/.kube/config
```
It holds the cluster API address, its certificate, and `exec: aws eks get-token --cluster-name eks-lab` so each call logs in with eks-admin's keys. Rerun it after every rebuild: a new cluster has a new address and certificate.

## Look around
$ kubectl get nodes
```output
NAME                                       STATUS   VERSION
ip-10-0-2-147.eu-west-2.compute.internal   Ready    v1.37.1   <- 10.0.2.x = private subnet 2b
ip-10-0-3-7.eu-west-2.compute.internal     Ready    v1.37.1   <- 10.0.3.x = private subnet 2c
```
$ kubectl get pods -A
```output
NAMESPACE     NAME                 READY   STATUS
kube-system   aws-node-…           2/2     Running   <- vpc-cni: pod IPs, 1 per node
kube-system   coredns-…            1/1     Running   <- DNS in the cluster, 2 copies
kube-system   kube-proxy-…         1/1     Running   <- routes traffic to pods, 1 per node
```
> 🐛 In the tutorial video this step failed with "access denied". `enable_cluster_creator_admin_permissions = true` in `eks.tf` avoided it: AWS authentication isn't the same as Kubernetes permission.

? What do the three system pods do?
- [ ] They run Memos, NGINX and Argo CD
- [x] aws-node gives pods VPC IP addresses, coredns is DNS inside the cluster, kube-proxy routes traffic to pods
- [ ] They're the EKS control plane
- [ ] They back up etcd
> Cluster = the whole system; node = a server (EC2); pod = a running app; namespace = a folder grouping related things.

# IRSA, Helm and the add-ons
@ icon: 🧩 · time: 75 min
**IRSA gives ExternalDNS and cert-manager permission to edit Route 53. ExternalDNS points the name at the load balancer; cert-manager proves ownership to Let's Encrypt and gets the certificate. Helm installs all of it.**

```mermaid
flowchart TB
  I["IRSA (permission, no stored keys)"] --> ED[ExternalDNS] & CM[cert-manager]
  ED -->|A record| R53[(Route 53<br/>lab.myegh.com)]
  CM -->|TXT record| R53
  LE[Let's Encrypt] -.checks.-> R53
  R53 --> OK["https://app.lab.myegh.com"]
```

## IRSA roles: irsa.tf
Each role trusts **one** service account in **one** namespace, and may only edit the lab zone.
```hcl file=terraform/irsa.tf
data "aws_route53_zone" "lab" {                     # "data" = look up something that already exists
  name = local.domain                               # lab.myegh.com -> gives us its ARN
}

module "cert_manager_irsa" {
  source  = "terraform-aws-modules/iam/aws//modules/iam-role-for-service-accounts"
  version = "~> 6.0"

  name            = "cert-manager"                  # IAM role name
  use_name_prefix = false                           # exactly "cert-manager", no random suffix

  attach_cert_manager_policy    = true              # TXT record permissions
  cert_manager_hosted_zone_arns = [data.aws_route53_zone.lab.arn]   # only this zone

  oidc_providers = {
    this = {
      provider_arn               = module.eks.oidc_provider_arn       # trust this cluster
      namespace_service_accounts = ["cert-manager:cert-manager"]      # namespace:serviceaccount
    }
  }
  tags = local.tags
}

# module "external_dns_irsa" is the same, with name = "external-dns",
# attach_external_dns_policy = true, external_dns_hosted_zone_arns,
# and "external-dns:external-dns"
```
Under the hood: the IAM role trusts the cluster's OIDC provider + that service account → Helm annotates the service account with the role ARN → the pod gets a signed token → the AWS SDK swaps it for temporary credentials (STS `AssumeRoleWithWebIdentity`).

## How Terraform reaches the cluster: the Helm provider
```hcl file=terraform/backend.tf
provider "helm" {
  kubernetes = {                                    # v3 syntax: "=" sign
    host                   = module.eks.cluster_endpoint
    cluster_ca_certificate = base64decode(module.eks.cluster_certificate_authority_data)
    exec = {                                        # fresh login each time
      api_version = "client.authentication.k8s.io/v1beta1"
      command     = "aws"
      args        = ["eks", "get-token", "--cluster-name", module.eks.cluster_name]
    }
  }
}
```

## Install the charts: helm.tf
My repo holds **no chart templates**. `helm.tf` says which public charts to install and where from; `helm/*.yaml` holds my settings. At `terraform apply`, Terraform downloads each chart, fills it with my values and installs it as a **release**.
```hcl file=terraform/helm.tf
resource "helm_release" "nginx_ingress" {
  name             = "nginx-ingress"
  repository       = "https://helm.nginx.com/stable"     # where the chart comes from
  chart            = "nginx-ingress"
  namespace        = "nginx-ingress"
  create_namespace = true
  depends_on       = [module.eks]                         # wait for cluster + admin access
  values           = [file("${path.module}/../helm/nginx-ingress.yaml")]
}

resource "helm_release" "cert_manager" {
  name             = "cert-manager"
  repository       = "https://charts.jetstack.io"
  chart            = "cert-manager"
  namespace        = "cert-manager"
  create_namespace = true
  depends_on       = [module.eks]
  values           = [file("${path.module}/../helm/cert-manager.yaml")]
  set = [{
    name  = "serviceAccount.annotations.eks\\.amazonaws\\.com/role-arn"   # dots escaped
    value = module.cert_manager_irsa.arn                                  # from irsa.tf, never copied by hand
  }]
}

# external_dns: same shape, repository kubernetes-sigs.github.io/external-dns,
#   values helm/external-dns.yaml, role-arn = module.external_dns_irsa.arn
# argocd: repository argoproj.github.io/argo-helm, chart argo-cd, values helm/argocd.yaml
```
| Chart | Namespace | Key settings in my values |
|---|---|---|
| nginx-ingress | nginx-ingress | IngressClass `nginx`, Service type LoadBalancer, NLB annotation |
| cert-manager | cert-manager | `crds.enabled`, `fsGroup: 1001`, DNS checks via 8.8.8.8 / 1.1.1.1 |
| external-dns | external-dns | provider aws, `domainFilters: lab.myegh.com`, `policy: sync`, `txtOwnerId: eks-lab` |
| argo-cd | argocd | `server.insecure: true` |

## My values files
```yaml file=helm/nginx-ingress.yaml
controller:
  ingressClass:
    name: nginx                    # Ingresses ask for class "nginx"
    setAsDefaultIngress: true      # used when an Ingress names no class
  service:
    type: LoadBalancer             # ask AWS for a load balancer
    annotations:
      service.beta.kubernetes.io/aws-load-balancer-type: "nlb"   # make it an NLB
```
```yaml file=helm/cert-manager.yaml
crds:
  enabled: true                    # install Certificate, ClusterIssuer, … types
securityContext:
  fsGroup: 1001                    # lets the pod read the IRSA token file
extraArgs:
  - --dns01-recursive-nameservers-only
  - --dns01-recursive-nameservers=8.8.8.8:53,1.1.1.1:53   # check TXT via public DNS
```
```yaml file=helm/external-dns.yaml
provider:
  name: aws                        # manage Route 53
env:
  - name: AWS_DEFAULT_REGION
    value: eu-west-2
domainFilters:
  - lab.myegh.com                  # only touch this zone
policy: sync                       # create AND delete records it owns
registry: txt                      # write an ownership TXT next to each record
txtOwnerId: eks-lab                # "owned by this cluster"
```

## Apply and check
$ terraform apply
```output
helm_release.nginx_ingress: Creation complete after 1m02s
helm_release.cert_manager: Creation complete after 58s
helm_release.external_dns: Creation complete after 31s
Apply complete!
```
$ helm list -A
```output
NAME            NAMESPACE       STATUS     CHART
cert-manager    cert-manager    deployed   cert-manager-v1.x
external-dns    external-dns    deployed   external-dns-1.x
nginx-ingress   nginx-ingress   deployed   nginx-ingress-2.x
```
$ kubectl get sa cert-manager -n cert-manager -o yaml | grep role-arn
```output
    eks.amazonaws.com/role-arn: arn:aws:iam::<account-id>:role/cert-manager
```
| Problem | Cause | Fix |
|---|---|---|
| Charts "forbidden" on a fresh build | Charts installed before admin access was ready | `depends_on = [module.eks]` |
| "cannot re-use a name that is still in use" | A failed install left a broken release | `helm uninstall`, then apply again |
| Destroy stuck on the VPC | The NLB was made by Kubernetes, not Terraform | Destroy NGINX first |

? Why did the cert-manager chart need `fsGroup: 1001`?
- [ ] To run cert-manager as root
- [x] So the pod can read the AWS token file that IRSA mounts into it
- [ ] To open port 1001 for Let's Encrypt
- [ ] To pick the 1001st certificate
> And why NLB, not ALB? The NLB is layer 4 and just passes traffic; NGINX does layer 7 routing and HTTPS. An ALB would need the AWS Load Balancer Controller.

# Memos live with HTTPS
@ icon: 🔒 · time: 45 min
**A ClusterIssuer tells cert-manager to use Let's Encrypt and Route 53; `memos.yaml` creates the app and an Ingress that asks for a certificate.**

```mermaid caption="How the objects find each other: by name and by label"
flowchart LR
  I["Ingress memos<br/>host app.lab.myegh.com"] -->|service.name: memos| S["Service memos<br/>80 → 5230"] -->|"selector app: memos"| P["Pod (label app: memos)<br/>:5230"]
  I -->|"annotation cluster-issuer"| CI["ClusterIssuer<br/>letsencrypt-prod"]
  I -->|tls.secretName| T["Secret memos-tls<br/>(written by cert-manager)"]
```

## The ClusterIssuer
```yaml file=k8s/cluster-issuer.yaml
apiVersion: cert-manager.io/v1          # a cert-manager type (from its CRDs)
kind: ClusterIssuer                     # usable from any namespace
metadata:
  name: letsencrypt-prod                # the Ingress annotation refers to this name
spec:
  acme:
    server: https://acme-v02.api.letsencrypt.org/directory   # Let's Encrypt production
    email: your-email@example.com                            # expiry warnings
    privateKeySecretRef:
      name: letsencrypt-prod            # Secret for the Let's Encrypt account key
    solvers:
      - dns01:
          route53:
            region: eu-west-2           # credentials come from IRSA
        selector:
          dnsZones:
            - lab.myegh.com             # use this solver for this zone
```
$ kubectl apply -f k8s/cluster-issuer.yaml && kubectl get clusterissuer
```output
clusterissuer.cert-manager.io/letsencrypt-prod created
NAME               READY   AGE
letsencrypt-prod   True    9s
```

## The app: memos.yaml
```yaml file=k8s/memos.yaml
apiVersion: v1
kind: Namespace
metadata:
  name: memos
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: memos
  namespace: memos
spec:
  replicas: 1                           # one pod: SQLite, no shared storage
  selector:
    matchLabels:
      app: memos
  template:
    metadata:
      labels:
        app: memos                      # the label the Service selects
    spec:
      enableServiceLinks: false         # stops MEMOS_PORT=tcp://… being injected
      containers:
        - name: memos
          image: neosmemo/memos:stable
          env:
            - name: MEMOS_PORT
              value: "5230"             # fix for the 502 (was port 0)
          ports:
            - containerPort: 5230
          resources:
            requests: { cpu: 100m, memory: 128Mi }
            limits: { memory: 256Mi }   # killed if it uses more
---
apiVersion: v1
kind: Service
metadata:
  name: memos
  namespace: memos
spec:
  selector:
    app: memos
  ports:
    - port: 80                          # the Ingress uses this
      targetPort: 5230                  # the pod port
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: memos
  namespace: memos
  annotations:
    cert-manager.io/cluster-issuer: letsencrypt-prod   # cert-manager: get a certificate
spec:
  ingressClassName: nginx
  tls:
    - hosts: [app.lab.myegh.com]
      secretName: memos-tls             # where the certificate goes
  rules:
    - host: app.lab.myegh.com           # ExternalDNS creates this record
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: memos
                port:
                  number: 80
```
What happens after `kubectl apply -f k8s/memos.yaml`:

| When | What |
|---|---|
| 0 s | Namespace, Deployment, Service and Ingress created |
| ~10 s | Pod pulls `neosmemo/memos:stable` and starts on 5230. cert-manager sees the annotation → Certificate → Order → Challenge, writes TXT `_acme-challenge.app.lab.myegh.com` |
| ~60 s | ExternalDNS (1-minute loop) creates A record `app.lab.myegh.com` → NLB |
| ~2 min | Let's Encrypt checks the TXT → issues the certificate → Secret `memos-tls`; NGINX picks it up |

## Bug 1: the certificate failed with NXDOMAIN
```mermaid
flowchart LR
  A[Ingress created] --> B["cert-manager asks<br/>Let's Encrypt at once"] --> C["'app.lab.myegh.com<br/>doesn't exist' → CACHED"]
  A --> D["ExternalDNS creates the<br/>record 1 min later (too late)"]
```
$ kubectl get certificate -n memos
```output
NAME        READY   SECRET      AGE
memos-tls   False   memos-tls   4m
```
$ kubectl describe challenge -n memos
```output
Reason: Waiting for DNS-01 challenge propagation: NXDOMAIN looking up app.lab.myegh.com
```
**Fix:** wait for the cached "doesn't exist" to expire, lower the zone's **SOA negative TTL** to 60 s, and create DNS **before** requesting the certificate. Check against the authoritative server, which never caches:
$ nslookup app.lab.myegh.com ns-888.awsdns-47.net
```output
Name:    app.lab.myegh.com
Address: <NLB IP>
```

## Bug 2: 502 Bad Gateway
```mermaid
flowchart LR
  S["Service named 'memos'"] --> E["Kubernetes injects<br/>MEMOS_PORT=tcp://172.20…:80"] --> M["Memos reads it<br/>as its port → port 0"] --> N["NGINX gets no answer → 502"]
```
The endpoints existed, so the link was fine. The pod logs gave it away:
$ kubectl logs -n memos deploy/memos --tail=5
```output
Memos is running on port 0
```
**Fix:** `enableServiceLinks: false` in the pod spec, and set `MEMOS_PORT: "5230"` explicitly.
$ curl -sI https://app.lab.myegh.com
```output
HTTP/2 200
server: nginx
```
> 🐛 Also hit: YAML "unrecognized type: bool" from a pasted comment character. Remove it and reapply.

> ⚠️ **Known gap:** no persistent storage. Notes are lost when the pod restarts, and Memos can't safely scale past 1 replica (each pod would have its own SQLite). Fix: a PersistentVolumeClaim on EBS (needs the EBS CSI driver), or an external database.

? Your Memos pods are Running and the Service has endpoints, but you get 502. What did it turn out to be?
- [ ] The certificate hadn't been issued
- [ ] The Service selector didn't match the pods
- [x] Kubernetes injected `MEMOS_PORT=tcp://…` because the Service is named memos, so Memos started on port 0
- [ ] The NLB health check failed
> 502 = no valid answer from the backend; 503 = no healthy backend at all; 504 = backend too slow. Endpoints existing ruled out 503-type problems, so the next stop was the pod logs.

# Argo CD (GitOps)
@ icon: 🐙 · time: 45 min
**Argo CD watches the `k8s/` folder in GitHub and keeps the cluster matching it, so you deploy with `git push` instead of `kubectl apply`.**

```mermaid
flowchart LR
  Y[you] -->|git push| G["GitHub<br/>EKS-memos-deployment/k8s"]
  A["Argo CD<br/>(in the cluster)"] -->|"compares every ~3 min"| G
  A -->|applies differences| K["cluster = GitHub"]
```

## Install Argo CD and log in
Argo CD is the fourth `helm_release` in `helm.tf`, with one setting:
```yaml file=helm/argocd.yaml
configs:
  params:
    server.insecure: true   # plain HTTP inside the cluster; port-forward (or NGINX) in front
```
$ kubectl get pods -n argocd
```output
argocd-application-controller-0          1/1   Running   <- compares Git with the cluster, applies changes
argocd-repo-server-…                     1/1   Running   <- downloads the repo, renders the YAML
argocd-server-…                          1/1   Running   <- web UI and API
argocd-redis-…                           1/1   Running   <- cache
argocd-dex-server-…                      1/1   Running   <- login / SSO
argocd-applicationset-controller-…       1/1   Running   <- many apps from a template
argocd-notifications-controller-…        1/1   Running   <- alerts (Slack, email)
```
$ kubectl port-forward svc/argocd-server -n argocd 8080:80
```output
Forwarding from 127.0.0.1:8080 -> 8080
```
Open **http://localhost:8080**: a private tunnel, so Argo CD isn't exposed to the internet.

## The Application
```yaml file=argocd/memos-app.yaml
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: memos
  namespace: argocd                     # Applications live in Argo CD's namespace
spec:
  project: default
  source:
    repoURL: https://github.com/EnamulRahman/EKS-memos-deployment.git   # public: no credentials
    targetRevision: main                # branch to follow
    path: k8s                           # cluster-issuer.yaml + memos.yaml
  destination:
    server: https://kubernetes.default.svc   # "this cluster"
    namespace: memos
  syncPolicy:
    automated:
      prune: true                       # delete what's deleted from Git
      selfHeal: true                    # undo manual kubectl changes
    syncOptions:
      - CreateNamespace=true
```
$ kubectl apply -f argocd/memos-app.yaml && kubectl get applications -n argocd
```output
application.argoproj.io/memos created
NAME    SYNC STATUS   HEALTH STATUS
memos   Synced        Healthy
```
> 🐛 `k8s/` was inside `terraform/` at first. Moved it to the repo root so the Application's `path: k8s` finds it.

## The replicas test
Change `replicas: 1` → `2` in `k8s/memos.yaml`, commit and push. No kubectl:
$ kubectl get pods -n memos
```output
NAME                     READY   STATUS    AGE
memos-6d8f7c9b5d-2xkqp   1/1     Running   3h
memos-6d8f7c9b5d-r7tlm   1/1     Running   14s
```
Argo CD saw `OutOfSync` (1 vs 2), applied Git's version, and reported `Synced` + `Healthy`. (Set it back to 1: two pods means two separate SQLite databases.)
**Rollback with GitOps:** `git revert` the commit and push; Argo CD syncs back.
? You `kubectl delete deployment memos -n memos` and it comes straight back. Why?
- [ ] Kubernetes never deletes Deployments
- [x] Argo CD's selfHeal restores whatever Git says; delete the Argo CD Application first
- [ ] The ReplicaSet recreates its Deployment
- [ ] prune is turned off
> That's why the destroy order is: Argo CD Application → Memos → NGINX → everything else. Push vs pull: CI running kubectl needs cluster credentials; Argo CD pulls from Git, so CI never holds cluster access.

# Makefile, pre-commit and GitHub Actions
@ icon: 🤖 · time: 60 min
**pre-commit checks code on the laptop before every commit; GitHub Actions checks it again on every push; the Makefile turns long commands into short ones.**

```mermaid
flowchart LR
  C[git commit] --> PC["pre-commit (laptop)<br/>whitespace · YAML · secrets · terraform fmt"] --> P[git push]
  P --> T["terraform job<br/>fmt · init -backend=false · validate"]
  P --> CK["checkov job<br/>insecure settings"]
  P --> TR["trivy job<br/>image CVEs"]
```

## The Makefile
Recipe lines start with a **Tab**.
```makefile file=Makefile
TF = terraform -chdir=terraform    # run Terraform in terraform/ from the repo root

fmt:
	$(TF) fmt -recursive

validate:
	$(TF) validate

apply:
	$(TF) apply
	aws eks update-kubeconfig --region eu-west-2 --name eks-lab
	kubectl apply -f argocd/memos-app.yaml

check:
	powershell -ExecutionPolicy Bypass -File check-costs.ps1

destroy:
	-kubectl delete -f argocd/memos-app.yaml --ignore-not-found
	-kubectl delete -f k8s/memos.yaml --ignore-not-found
	powershell -Command "Start-Sleep 60"
	$(TF) destroy -target=helm_release.nginx_ingress -auto-approve
	powershell -Command "Start-Sleep 120"
	$(TF) destroy -auto-approve
	$(MAKE) check
```
A leading `-` means "carry on if this fails". `check-costs.ps1` runs one AWS CLI query per billable thing (EKS clusters, EC2 instances, NAT gateways, load balancers, Elastic IPs, volumes). Empty output means nothing is running:
```powershell file=check-costs.ps1
"EKS: " + (aws eks list-clusters --region eu-west-2 --query "clusters" --output text)
```
> 🐛 "No rule to make target 'check'": the target wasn't saved. And Makefile text pasted into `check-costs.ps1` broke the script.

## pre-commit
```yaml file=.pre-commit-config.yaml
repos:
  - repo: https://github.com/pre-commit/pre-commit-hooks
    rev: v5.0.0
    hooks:
      - id: trailing-whitespace          # fixer: removes spaces at line ends
      - id: end-of-file-fixer            # fixer: adds a final newline
      - id: check-yaml
        args: [--allow-multiple-documents]   # memos.yaml has several --- documents
      - id: detect-private-key
      - id: detect-aws-credentials
        args: [--allow-missing-credentials]
  - repo: local
    hooks:
      - id: terraform-fmt
        name: terraform fmt
        entry: terraform fmt -check -recursive terraform   # check only; fix with make fmt
        language: system                 # use installed Terraform (no bash on Windows)
        pass_filenames: false
        files: \.tf$
```
$ pre-commit install && git commit -m "add CI"
```output
trim trailing whitespace.................................................Passed
fix end of files.........................................................Failed
- hook id: end-of-file-fixer
- files were modified by this hook
```
A **fixer** changed files, so the commit was blocked. `git add .` and commit again: all Passed.

## GitHub Actions: three jobs
```yaml file=.github/workflows/ci.yml
name: CI
on:
  push:
    branches: [main]
  pull_request:

jobs:
  terraform:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: terraform
    steps:
      - uses: actions/checkout@v4
      - uses: hashicorp/setup-terraform@v3
      - run: terraform fmt -check -recursive
      - run: terraform init -backend=false    # providers + modules, no S3, no AWS keys
      - run: terraform validate

  checkov:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: pip install checkov
      - run: checkov -d terraform -d k8s --soft-fail   # report, don't fail (lab)

  trivy:
    runs-on: ubuntu-latest
    steps:
      - run: docker run --rm aquasec/trivy:latest image --severity HIGH,CRITICAL neosmemo/memos:stable
```
All three jobs run in parallel on fresh runners; the Actions tab went green.
? Why `terraform init -backend=false` in CI?
- [ ] It makes init faster by skipping providers
- [x] CI only checks the code, so it needs no state and no AWS keys
- [ ] The S3 backend doesn't work on Linux
- [ ] It forces a fresh state file each run
> Checkov = insecure settings in my Terraform and YAML; Trivy = known CVEs in the image. pre-commit can be skipped (`--no-verify`), so CI is the real gate. Production: drop `--soft-fail`, and add OIDC + plan on PRs, apply on merge.

# README, debugging and trade-offs
@ icon: 📐 · time: 30 min
**A README with a Mermaid diagram explains the project to anyone who opens the repo. The debugging playbook and the trade-offs table are the best interview material.**

## The README diagram
GitHub draws Mermaid from text:
```text file=README.md
flowchart TD
  U[User browser] --> R53[Route 53<br/>lab.myegh.com]
  R53 --> NLB[Network Load Balancer<br/>public subnets]
  NLB --> NGINX[NGINX Ingress<br/>HTTPS ends here]
  NGINX --> SVC[Memos Service]
  SVC --> POD[Memos Pod :5230<br/>private subnets]
  EDNS[ExternalDNS] -->|A record| R53
  CM[cert-manager] -->|TXT proof| R53
  CM --> LE[Let's Encrypt]
  GH[GitHub repo k8s/] --> ARGO[ArgoCD]
  ARGO -->|syncs| SVC
```
README sections: what it is (1 line) · architecture diagram · tools · how to run (`make apply` / `destroy` / `check`) · problems solved.

## Debugging playbook
App not loading? Work along the request path:
| Layer | Command | Looking for |
|---|---|---|
| DNS | `nslookup app.lab.myegh.com ns-888.awsdns-47.net` | the record exists (asked without caches) |
| HTTPS | `kubectl get certificate -n memos` then `kubectl describe challenge -n memos` | READY True, or why not |
| NGINX | `kubectl get svc -n nginx-ingress` | a load balancer address |
| Link | `kubectl get endpoints memos -n memos` | the Service finds the pod |
| App | `kubectl logs -n memos deploy/memos` | listening on 5230 |
Bypass DNS caches to test HTTPS: `curl -sI --resolve app.lab.myegh.com:443:<NLB IP> https://app.lab.myegh.com`.

## Design decisions and trade-offs
| Decision | What I did | Why | Production would |
|---|---|---|---|
| Cluster access | Public API endpoint | kubectl from my laptop | Private endpoint + VPN, or an IP allow-list |
| IAM | eks-admin with AdministratorAccess | Speed while learning | Least-privilege role, SSO with temporary keys |
| NAT | 1 NAT gateway | Cost | 1 per AZ |
| Load balancer | NLB + NGINX | Layer 7 in NGINX, no extra controller | Same, or ALB via the AWS Load Balancer Controller |
| NGINX replicas | 1 | Lab | 2+ spread across nodes |
| DNS | Separate lab.myegh.com zone | Robots can't break myegh.com | Same idea per environment |
| Certificates | DNS-01 via Route 53 | Already had the zone + IRSA | Same |
| Storage | None | Kept scope small | EBS CSI driver + PVC, or RDS |
| Deploys | Argo CD from a public repo | GitOps | Private repo + deploy key, separate environments |
| CI | Checkov `--soft-fail` | Learning | Hard fail on serious findings |
? The single biggest lesson from this project?
- [ ] Always use the latest Kubernetes version
- [x] Order matters: DNS before certificates, admin access before Helm, NGINX before the VPC on destroy
- [ ] Never use community modules
- [ ] Helm charts must live in your own repo
> Every bug in this project was an ordering problem: the NXDOMAIN cache, "forbidden" charts, and the VPC that wouldn't delete.

# Destroy (every session)
@ icon: 🧹 · time: 10 min
Kubernetes created some AWS resources itself (the **NLB** and the **DNS records**). Terraform doesn't know about them, so remove them **first**, or the VPC can't be deleted and the NLB keeps billing.

```mermaid
flowchart LR
  A["1. Argo CD Application<br/>(stop selfHeal)"] --> B["2. Memos<br/>(ExternalDNS removes records)"] --> C["3. NGINX<br/>(NLB goes)"] --> D["4. everything else"] --> E["5. make check"]
```

## make destroy, then make check
$ make destroy
```output
application.argoproj.io "memos" deleted
namespace "memos" deleted …
helm_release.nginx_ingress: Destruction complete after 41s
Destroy complete!
module.eks.aws_eks_cluster.this[0]: Destruction complete after 6m02s
Destroy complete!
EKS:
EC2:
NAT:
LB:
EIP:
Volumes:
```
Every label is empty: nothing billable is left. The S3 state bucket and the two hosted zones stay (about $1 a month) for next time.
> 🐛 Once I found the cluster still running at the start of a session: I'd rebuilt it earlier and forgotten to destroy. `make check` at the start of a session catches that too.

? Why delete NGINX before the rest of the stack?
- [ ] NGINX holds the Terraform state lock
- [x] Its LoadBalancer Service created the NLB; deleting it removes the NLB, which otherwise blocks the VPC deletion
- [ ] Argo CD would reinstall the VPC
- [ ] NGINX is the most expensive resource
> What Kubernetes created, Kubernetes should delete. Then Terraform can remove the VPC cleanly.

# Level up: close the gaps
@ icon: 🚀 · time: open-ended
The project works. These are the production improvements an interviewer will ask about, and each is a good next commit.

## Persistent storage for Memos
Add the **EBS CSI driver** as an EKS add-on (with its own IRSA role), then a **PersistentVolumeClaim** mounted at `/var/opt/memos`. Notes survive restarts. Still 1 replica: an EBS volume attaches to one node (ReadWriteOnce).
```yaml
volumes:
  - name: data
    persistentVolumeClaim:
      claimName: memos-data      # PVC with storageClassName: gp3, 1Gi
```

## Resilience
- `controller.replicaCount: 2` for NGINX, spread across nodes
- `single_nat_gateway = false` (one NAT per AZ)
- A PodDisruptionBudget so node upgrades don't drop NGINX

## Security
- `endpoint_public_access = false`, or `endpoint_public_access_cidrs = ["<your IP>/32"]`
- Replace eks-admin's AdministratorAccess with a scoped role or SSO
- Remove Checkov's `--soft-fail`; fix or explicitly skip each finding with a reason
- Pin the Memos image to a version or digest, not `:stable`
- Secrets from AWS Secrets Manager via the External Secrets Operator (with IRSA)

## Automation and observability
- **OIDC for GitHub Actions**, `terraform plan` on pull requests and `apply` on merge behind an approval
- **kube-prometheus-stack** (Prometheus + Grafana) as another `helm_release`
- An HPA for Memos once storage is shared, plus Cluster Autoscaler or Karpenter for nodes
? Why can't you just set `replicas: 3` once you've added an EBS-backed PVC?
- [ ] EBS volumes can't hold SQLite
- [x] An EBS volume attaches to one node at a time (ReadWriteOnce), and SQLite isn't built for several writers; scaling needs shared storage or a real database
- [ ] PVCs only work with StatefulSets
- [ ] Memos doesn't support more than 2 replicas
> For more than one replica: move Memos to PostgreSQL (e.g. RDS), which it supports, then scale and add an HPA.
