# DevOps Scroll

A doomscrolling DevOps course. It takes an absolute beginner to someone who can **containerise an app, build its cloud infrastructure with Terraform and automate every change with CI/CD**, one swipe at a time.

The whole course uses one worked example: **[Memos](https://github.com/usememos/memos)**, an open-source note-taking app. You learn the concepts with it, then build a production-style AWS platform for it yourself in the Build Lab:

```
Memos source → Docker (multi-stage image) → Terraform (VPC, ALB, ECS Fargate, ECR, ACM, Route 53)
            → GitHub Actions (build, scan, deploy with OIDC, health check, rollback)
```

All content is built into the app: no backend, no accounts and no project of your own needed to start. It works offline once installed, and progress is saved on each device. Use ☁️ Sync to carry it between devices.

## Five tabs

| Tab | What it is |
| --- | --- |
| 📚 **Learn** | 22 modules from **Beginner → Intermediate → Advanced**: 105 lessons and ~470 short cards, one idea each, with ~110 diagrams, real code and a quick check after every lesson. Includes a four-module **Kubernetes** track (core → workloads → config & networking → EKS, Helm, GitOps & monitoring), plus **🧭 My EKS project**: my real EKS-memos-deployment project in 57 cards, with 🔧 notes from it throughout the Kubernetes, Terraform, CI/CD and DNS modules |
| 🛠️ **Lab** | Two hands-on tracks with a practice terminal and checkpoint questions:<br>**🐳 ECS on AWS** (15 stages): Dockerise the Memos example → Terraform (VPC, ALB, ECS Fargate) → GitHub Actions → break-it drills → production upgrades.<br>**☸️ My EKS project** (12 stages): my EKS-memos-deployment project rebuilt step by step with the real code: IAM user and tools → `lab.myegh.com` DNS delegation → Terraform VPC + EKS (S3 state with native locking) → kubectl → IRSA + Helm add-ons (NGINX/NLB, cert-manager, ExternalDNS) → Memos over HTTPS (and the NXDOMAIN and 502 bugs) → Argo CD → Makefile, pre-commit, GitHub Actions with Checkov and Trivy → README, debugging playbook and trade-offs → safe destroy → level-up ideas |
| 🚀 **Your own project** | Two personalised Lab tracks for doing a project yourself, like the Memos example. Tap **⚙️ My project** to enter your app name, port, health path, GitHub username, domain, Region and so on, and every command and code snippet fills in your values.<br>**🚀 Your ECS project** (16 stages): pick an app → run it → containerise (multi-stage, non-root, Compose with Postgres) → bootstrap → Terraform modules (network, security groups, ECR, IAM, RDS with Secrets Manager, ALB + ACM + Route 53, ECS with 2 tasks, circuit breaker and autoscaling) → CI (tests, Checkov, Trivy) → CD (plan on PR, approval, deploy, health check, rollback) → alarms → hardening → docs → clean-up.<br>**🛳️ Your EKS project** (11 stages): the same app on EKS with Terraform, External Secrets, a Helm chart with HPA, NGINX ingress + cert-manager + ExternalDNS, monitoring, a Helm deploy pipeline and an ECS-vs-EKS write-up |
| 🧠 **Quiz** | ~280 multiple-choice questions from [tech-vault](https://github.com/moabukar/tech-vault) and revision notes, plus every lesson check. Explanations after each answer; missed questions come back |
| 🎯 **Scenarios** | 47 interview scenarios as multiple choice with feedback on every option: 21 set in the ECS example project, 12 on Kubernetes and EKS |
| 📰 **News** | Live DevOps posts from dev.to and Hacker News (`feed/`) |

## Use your own values

The example uses placeholders: `your-username` (GitHub), `example.com` / `memos.example.com` (domain), `memos-tfstate-example` (state bucket) and `123456789012` (AWS account). Swap in your own when you build it for real.

> ⚠️ Building either Lab track for real creates billable AWS resources (NAT gateways, load balancers and, for EKS, the control plane cost money every hour). Set a budget alert first and run the clean-up steps when you finish practising.

## Carry on across devices

Progress is saved in your browser: Learn cards seen, ticked Lab steps, Quiz and Scenario answers, and your ⚙️ My project values. To continue on another device, tap **☁️** in the top bar. Scan the QR code with your phone, or copy the link and send it to yourself. Opening the link on the other device **merges** progress, so you can sync either way as often as you like and nothing is lost.

It's free and needs no account. The progress is packed (a few hundred characters) into the `#sync=` part of the link. Browsers never send that part to a server, so nothing is stored online. Both devices need to be on the same version of the app, so refresh both first if the app says they differ.

Tests: `python3 -m http.server 8766`, then `node tests/sync.test.js` and `node tests/sync-hostile.test.js` (needs Playwright). The second one checks that a tampered link can't break the app or pollute JavaScript objects.

## Run it

```bash
python3 -m http.server 8000      # then open http://localhost:8000
```
On a phone: host it (e.g. GitHub Pages), open the URL and choose **Add to Home Screen**.
Keyboard: `j`/`k` scroll · `a`–`d` answer · `m` menu · `1`–`5` switch tab.

## Editing content

All content is Markdown in `content/` (format: [content/README.md](content/README.md)):

```bash
pip install -r scripts/requirements.txt
python3 scripts/build_content.py
```

## Credits

[Memos](https://github.com/usememos/memos) is the example app (MIT). Questions adapted from [tech-vault](https://github.com/moabukar/tech-vault) (Apache-2.0). Diagrams by [Mermaid](https://mermaid.js.org) (MIT, bundled in `vendor/`).
