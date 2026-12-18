import {admin} from './auth.mjs';
import {query} from './db.mjs';
import {loadAppearance} from './dashboard-preferences.mjs';
import {gamingIntakeEnabled} from './gaming-access.mjs';

export async function dashboardSession(owner) {
  owner ??= await admin();
  return {
    readOnly: process.env.MIGRATION_READ_ONLY !== '0',
    gamingIntakeEnabled: gamingIntakeEnabled(),
    uploadsEnabled: Boolean(process.env.MEDIA_STORAGE_ROOT),
    user: {name: owner.name, email: owner.email},
    appearance: await loadAppearance(owner.id, query)
  };
}
