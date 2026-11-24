# Deploying on Google Cloud (Compute Engine, Ubuntu 24.04)

The installer is the same as everywhere else (`README.md`); this page covers only what is specific to Google Cloud. Nothing here
is run by the scripts: you run the `gcloud` commands (or use the console), and the installer never changes Google Cloud settings.
Replace `PROJECT`, `REGION`, `ZONE`, `YOUR.IP.ADDR.ESS`. Google Cloud facts below were checked against Google's documentation on 2026-11-24;
prices and free-tier limits change, so confirm them in the console / pricing calculator before you create anything.

## Decide first: cost and region
| Fact (Google documentation) | What it means here |
|---|---|
| Free Tier: one non-preemptible `e2-micro` per month in **us-west1, us-central1 or us-east1**, 30 GB standard persistent disk, 1 GB/month egress from North America | The free machine has **1 GB RAM** and is in the US. |
| External IPv4 address: **$0.005/hour while in use** (about $3.65/month); a reserved address that is *not* attached costs $0.01/hour. The pricing page lists no Free Tier exemption | Even a "free" VM with a public IPv4 is expected to cost a few dollars a month. Check Billing after one day. Set a budget alert. |
| Outbound **port 25 is blocked**; SMTP over TLS on **587 and 465 is exempt** | The app's existing SMTP settings (587, STARTTLS) work. Never use port 25. |

Two consequences:
1. **Latency.** Your Neon database is in Singapore (`aws-ap-southeast-1`). A free-tier VM in the US adds roughly 200 ms to *every* database query, and
   pages make several. For a snappy site use a Compute Engine region near Singapore (`asia-southeast1`) or Mumbai (`asia-south1`); those are paid,
   so use a small paid machine type (e2-small, 2 GB RAM, is the smallest comfortable size) and check the price in the calculator.
2. **1 GB RAM is tight.** It works only with swap (below) and a slow first build; or build the image elsewhere and push it
   (`deploy.sh --multiplatform-push`). Prefer 2 GB.

The $300 new-customer trial credit (if your account is eligible) covers these costs for its duration; you remain responsible for charges after it ends.

## 1. Create the network pieces (run once)
```bash
gcloud config set project PROJECT
# A reserved address so the IP never changes (billed at the in-use rate while attached to the VM)
gcloud compute addresses create srs-emarket-ip --region=REGION
# Web traffic only to VMs carrying the tag
gcloud compute firewall-rules create srs-emarket-web --network=default --direction=INGRESS --action=ALLOW \
  --rules=tcp:80,tcp:443 --source-ranges=0.0.0.0/0 --target-tags=srs-emarket
# The default network allows SSH from the whole internet (default-allow-ssh, 0.0.0.0/0). Restrict it to your IP:
gcloud compute firewall-rules update default-allow-ssh --source-ranges=YOUR.IP.ADDR.ESS/32
```
Do not open 4000 (Node), 5432 or 6379. Better still: allow 80/443 only from Cloudflare (the ranges at https://www.cloudflare.com/ips, replacing
`--source-ranges=0.0.0.0/0`), so nobody can bypass Cloudflare. Check that your current SSH session survives before you close it.
To avoid a public SSH port entirely, use Identity-Aware Proxy: allow `tcp:22` from `35.235.240.0/20` (Google's IAP range; confirm it in Google's IAP
documentation) and connect with `gcloud compute ssh srs-emarket --zone=ZONE --tunnel-through-iap`.

## 2. Create the VM
```bash
gcloud compute instances create srs-emarket --zone=ZONE --machine-type=e2-small \
  --image-family=ubuntu-2404-lts-amd64 --image-project=ubuntu-os-cloud \
  --boot-disk-size=30GB --boot-disk-type=pd-balanced --tags=srs-emarket --address=srs-emarket-ip \
  --shielded-secure-boot
```
(Confirm the image family with `gcloud compute images list --filter="name~ubuntu-2404" --no-standard-images` if the command reports it missing.
`e2-micro` is the free-tier size; use it only with the swap step. This is an x86_64/amd64 VM, so there is no ARM compatibility question; the installer
detects the architecture either way.) Optional: a separate data disk; if you attach one, format it yourself and put its UUID in `DATA_VOLUME_UUID`.

## 3. On the VM (after `gcloud compute ssh srs-emarket --zone=ZONE`)
```bash
sudo apt-get update && sudo apt-get install -y git
# 1 GB machines only: 2 GB swap (the installer does not create swap for you)
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
git clone https://github.com/srirangatechsolutionsnithin/sri-ranga-tech-emarketplace.git && cd sri-ranga-tech-emarketplace
git checkout feature/completion-ui-v1.0.17      # the branch you intend to run
sudo bash deploy/linux/install.sh --check-only   # read-only; then run install.sh without it
```
Then follow "First deployment" in `README.md` (env files, Cloudflare Origin Certificate, `validate.sh`, `deploy.sh --dry-run`, `deploy.sh`).
The installer's memory check accepts RAM + swap together (minimum 1500 MB combined and 900 MB physical), so a 1 GB VM with 2 GB swap passes with a warning.

## 4. DNS and TLS (Cloudflare account that holds sri-ranga.com)
`A emarket -> <the reserved address>`, Proxied; Full (strict) with a Cloudflare Origin Certificate on the VM. The reserved address:
`gcloud compute addresses describe srs-emarket-ip --region=REGION --format='value(address)'`. No other DNS record is touched.

## 5. Backups outside the VM
`BACKUP_REMOTE=rclone:<remote>:<path>` with an rclone remote for a Google Cloud Storage bucket or Google Drive, or `rsync:` to another machine.
Disk snapshots are an extra, not a substitute for the database dump (Neon is the database; the VM holds only uploads and configuration).

## Not done by me
No Google Cloud resources were created (no credentials in my environment, and some steps cost money). Nothing was changed in Cloudflare or Neon.
