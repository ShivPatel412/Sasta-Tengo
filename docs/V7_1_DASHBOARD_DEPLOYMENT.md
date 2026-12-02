# V7.1 dashboard deployment

Target is Gaming Studio in Vercel's existing `sasta-tengo` project. Website commit `106cdb9` reached Ready in production deployment `dpl_ALHVtLu3KRXAmWgfB2Fniukgao6p`, with `www.shivpatel.in` assigned. [Gaming Studio](https://www.shivpatel.in/dashboard/funny-reels)

Master Controller active version `1f4ea0a9-e394-4efe-b66d-21b6149bacaf` adds the authenticated Dashboard webhook. Previous inactive draft was `7966a5f6-81f9-479c-869a-29d77f8048fb`. The existing collector was backed up at `/var/backups/shiv-gaming-v71-20261202T141522Z/collector.py`. The isolated queue timer is active. The website status feed uses the same production authentication as before.

## Rollback

Unpublish the retained controller if intake must stop. Disable only `v7-dashboard-queue.timer` and let any active worker reach a safe boundary. Restore the prior collector only if needed. Revert the website release on `main` or select the preceding stable Vercel deployment. Retain source media, checkpoint and publication receipts, both queue ledgers, and existing system services.
