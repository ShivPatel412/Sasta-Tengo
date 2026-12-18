import { readFile } from 'node:fs/promises';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { isPg } from './dialect-sql.mjs';
import { ORDERED_PG_MIGRATIONS, splitPgStatements } from './pg-migration-runner.mjs';

export async function initializeFreshDatabase(connection, { schema = process.env.PGAPP_SCHEMA || 'sasta' } = {}) {
  const pg = isPg();
  if (pg) {
    const res = await connection.query("SELECT table_name FROM information_schema.tables WHERE table_schema = $1 AND table_type = 'BASE TABLE'", [schema]);
    if (res.rows.length) throw new Error('Database is not empty. Choose a new database; existing tables will not be changed.');
    for (const { filename } of ORDERED_PG_MIGRATIONS) {
      const sql = await readFile(new URL(`../scripts/postgresql/${filename}`, import.meta.url), 'utf8');
      for (const statement of splitPgStatements(sql)) await connection.query(statement);
    }
    return;
  }
  const [rows] = await connection.query('SHOW TABLES');
  if (rows.length) throw new Error('Database is not empty. Choose a new database; existing tables will not be changed.');
  // Only execute repository-owned DDL; never execute an uploaded SQL backup here.
  for (const file of ['000-fresh-portfolio.sql','001-next-support.sql','002-dashboard-appearance.sql','003-project-automation.sql','004-control-snapshot.sql','006-workspace-management.sql','007-lead-conversations.sql','010-v7-intake.sql','011-v7-framing.sql','012-shiv-whatsapp-leads.sql','014-rsvps.sql','016-phase4-automation.sql','017-phase4-notifications.sql','019-phase4-monitoring.sql','020-master-notification-reads.sql','021-master-project-order-index.sql','022-crm-manual-contacts.sql','023-crm-sales-leads.sql','024-crm-appointments.sql','025-crm-notes.sql','026-crm-automation.sql','027-md03-tasks.sql','028-md04-projects.sql','029-md05-experience.sql','030-md06-gaming-studio.sql','031-md08-job-hunter.sql','032-md09-master-settings.sql','033-md10-idea-vault.sql','034-md11-knowledge-base.sql','035-md12-ai-model-lab.sql','036-md15-prompt-library.sql','037-md13-business-hub.sql','038-md14-personal-roadmap.sql','039-md16-server-control.sql','040-md17-automation-center.sql']) {
    const sql = await readFile(new URL(`../scripts/${file}`,import.meta.url),'utf8');
    for (const statement of sql.replace(/^\s*--.*$/gm,'').split(';').map(s=>s.trim()).filter(Boolean)) await connection.query(statement);
  }
}

export async function adminRecord(email, name, password) {
  email=z.email().max(255).parse(email.trim().toLowerCase());
  name=z.string().trim().min(1).max(255).parse(name);
  if (typeof password!=='string'||password.length<12||Buffer.byteLength(password,'utf8')>72) throw new Error('Use a password of at least 12 characters and at most 72 UTF-8 bytes.');
  return {email,name,password:await bcrypt.hash(password,12)};
}

export async function createInitialAdmin(connection, record) {
  if (isPg()) {
    const res = await connection.query('SELECT id FROM users LIMIT 1');
    if (res.rows.length) throw new Error('A user already exists. This setup command will not create or overwrite accounts.');
    await connection.query('INSERT INTO users (name,email,password,created_at,updated_at) VALUES ($1,$2,$3,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)',[record.name,record.email,record.password]);
    return;
  }
  const [rows] = await connection.execute('SELECT id FROM users LIMIT 1');
  if (rows.length) throw new Error('A user already exists. This setup command will not create or overwrite accounts.');
  await connection.execute('INSERT INTO users (name,email,password,created_at,updated_at) VALUES (?,?,?,UTC_TIMESTAMP(),UTC_TIMESTAMP())',[record.name,record.email,record.password]);
}
