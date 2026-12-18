import {jobHunterConfigured} from '../../../../lib/job-hunter.mjs';
import { admin } from '../../../../lib/auth.mjs';
import { handle } from '../../../../lib/db.mjs';
import { storedSnapshot } from '../../../../lib/control-feed.mjs';
import { sourceFresh } from '../../../../lib/master-dashboard.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    await admin();
    const snapshot = await storedSnapshot().catch(() => null);
    const e = process.env;
    return Response.json({
      database: true,
      n8nTelemetry: sourceFresh(snapshot, 'n8n'),
      dockerTelemetry: sourceFresh(snapshot, 'docker'),
      integrations: {
        github: Boolean(e.PROJECT_GITHUB_OWNER && e.PROJECT_AUTOMATION_KEY?.length >= 32),
        jobHunter: jobHunterConfigured(e),
        gaming: Boolean(e.REELS_N8N_WEBHOOK_URL && e.REELS_N8N_WEBHOOK_AUTH),
        mail: e.MAIL_DELIVERY_ENABLED === '0' ? 'Paused' :
          ['SMTP_HOST','SMTP_FROM','SMTP_USER','SMTP_PASSWORD','LEAD_RECIPIENT'].every(name => e[name]) ? 'Configured' : 'Not configured',
      },
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  });
}
