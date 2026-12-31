# Verifying coordinated backups on a Linux installation

The backup service and the manual `deploy/linux/backup.sh` entry point use the
same implementation. No additional photo-worker timer installation is required.

- The backup directory contains a local `.backup.lock`. Concurrent backup
  invocations exit before creating a dump or changing a timer.
- Immediately before archiving application data, the script temporarily stops
  only the running photo-sync and photo-request **timers**. In-flight worker
  services are allowed to finish (up to 61 minutes); they are not killed.
  Installed but inactive timers remain inactive.
- The complete application data directory, including `assets/staging`, original
  and processed images, the review ledger, request queue and published data, is
  archived. The API, database and mail service are not stopped.
- If a live file changes during tar, the script retries the complete archive
  at most twice. A persistent change or a fatal tar/verification error fails
  the backup. No file is excluded and no tar warning is treated as success.
- Previously running timers are restarted when the archive function exits,
  including normal failures and handled interrupts. If restarting a timer
  fails, the backup fails with an actionable warning.
- Database and archive integrity checks, optional encryption, checksums,
  off-site copy and retention remain in place. `last-success` is updated
  atomically only after successful completion.

## Verify on the production VM after deploying the revision

Use the existing install configuration and backup service. No database restore,
container restart, change to photo approval policy or data deletion is needed.

```bash
sudo systemctl daemon-reload
sudo systemctl start sri-ranga-emarket-backup.service
sudo journalctl -u sri-ranga-emarket-backup.service -n 80 --no-pager
sudo bash deploy/linux/healthcheck.sh --config /etc/sri-ranga-emarket/install.conf
sudo systemctl list-timers sri-ranga-assets-sync.timer sri-ranga-assets-requests.timer --no-pager
```

If the backup service is not installed, run the same manual backup entry point
instead (not both at once):

```bash
sudo bash deploy/linux/backup.sh --config /etc/sri-ranga-emarket/install.conf
```

Look for database and application-data verification, checksum verification,
`backup complete` and a fresh backup in the health check. Confirm that the
previously active photo timers are running again.

Do not launch a separate manual photo job or deployment while a backup is
archiving data. The scheduled jobs are coordinated automatically; manual
writers and API uploads cannot be frozen using these timers. The bounded tar
retries detect file changes reported by tar, not a transactional snapshot
across the database and filesystem. If a process is forcibly killed (SIGKILL)
or the host crashes, shell traps cannot run. Inspect the timer states and
restart **only** those that were active before the interruption.

This change preserves existing backup and retention semantics. It does not
replace an off-site backup, independent restore drill, or snapshot-based
disaster recovery strategy.
