# Environment inventory

Names only. Present means the key exists. Earlier staged tests cover DB/auth and local media. Runtime provider integrations require credentials and separate acceptance. NEXT_PUBLIC names are browser-facing build inputs. Keep all keys, tokens and passwords server-only.

| Name | Historical source | Candidate source | Live presence | Class |
|---|---|---|---|---|
| ADMIN_EMAIL | yes | yes | present | Server/configuration |
| APP_ORIGIN | yes | yes | present | Server/configuration |
| BLOB_READ_WRITE_TOKEN | yes | — | absent | Server/configuration |
| CONTROL_ROOM_PUSH_KEY | yes | yes | absent | Server/configuration |
| CONTROL_ROOM_SNAPSHOT_PATH | yes | yes | absent | Server/configuration |
| CRON_SECRET | yes | yes | absent | Server/configuration |
| DB_HOST | yes | yes | present | Server/configuration |
| DB_NAME | yes | yes | present | Server/configuration |
| DB_PASSWORD | yes | yes | present | Server/configuration |
| DB_PORT | yes | yes | present | Server/configuration |
| DB_SSL | yes | yes | present | Server/configuration |
| DB_SSL_CA | yes | yes | absent | Server/configuration |
| DB_USER | yes | yes | present | Server/configuration |
| GITHUB_TOKEN | yes | yes | absent | Server/configuration |
| LEADS_CALLBACK_KEY | yes | yes | absent | Server/configuration |
| LEADS_DISPATCH_KEY | yes | yes | absent | Server/configuration |
| LEADS_N8N_WEBHOOK_KEY | yes | yes | absent | Server/configuration |
| LEADS_N8N_WEBHOOK_URL | yes | yes | absent | Server/configuration |
| LEAD_RECIPIENT | yes | yes | absent | Server/configuration |
| LOCAL_PREVIEW | yes | yes | present | Server/configuration |
| MAIL_DELIVERY_ENABLED | — | yes | present | Server/configuration |
| MASTER_DASHBOARD_ENABLED | yes | yes | absent | Server/configuration |
| MEDIA_BASE_URL | yes | yes | absent | Server/configuration |
| MEDIA_STORAGE_ROOT | — | yes | present | Server/configuration |
| MIGRATION_READ_ONLY | yes | yes | present | Server/configuration |
| NEXT_PUBLIC_LEADS_ENABLED | yes | yes | absent | Browser/build |
| NEXT_PUBLIC_STUDIO_GOOGLE_APP_ID | yes | yes | absent | Browser/build |
| NEXT_PUBLIC_STUDIO_GOOGLE_CLIENT_ID | yes | yes | absent | Browser/build |
| NEXT_PUBLIC_STUDIO_GOOGLE_PICKER_KEY | yes | yes | absent | Browser/build |
| NODE_ENV | yes | yes | present | Server/configuration |
| NOTIFICATION_EMAIL | yes | yes | absent | Server/configuration |
| PHOTO_WORKER_TOKEN | yes | yes | absent | Server/configuration |
| PROJECT_AUTOMATION_AUTO_PUBLISH | yes | yes | present | Server/configuration |
| PROJECT_AUTOMATION_KEY | yes | yes | absent | Server/configuration |
| PROJECT_GITHUB_OWNER | yes | yes | absent | Server/configuration |
| PROJECT_WORKER_TOKEN | yes | yes | absent | Server/configuration |
| RATE_LIMIT_SECRET | yes | yes | present | Server/configuration |
| REELS_N8N_WEBHOOK_AUTH | yes | yes | absent | Server/configuration |
| REELS_N8N_WEBHOOK_URL | yes | yes | absent | Server/configuration |
| SHIV_JOB_API_TOKEN | yes | yes | absent | Server/configuration |
| SMTP_FROM | yes | yes | absent | Server/configuration |
| SMTP_HOST | yes | yes | absent | Server/configuration |
| SMTP_PASSWORD | yes | yes | absent | Server/configuration |
| SMTP_PORT | yes | yes | absent | Server/configuration |
| SMTP_SECURE | yes | yes | absent | Server/configuration |
| SMTP_USER | yes | yes | absent | Server/configuration |
| STUDIO_BLOB_READ_WRITE_TOKEN | yes | — | absent | Server/configuration |
| STUDIO_BLOB_STORE_ID | yes | — | absent | Server/configuration |
| STUDIO_CALLBACK_KEY | yes | yes | absent | Server/configuration |
| STUDIO_DISPATCH_KEY | yes | yes | absent | Server/configuration |
| STUDIO_N8N_WEBHOOK_KEY | yes | yes | absent | Server/configuration |
| STUDIO_N8N_WEBHOOK_URL | yes | yes | absent | Server/configuration |
| STUDIO_UPLOAD_BYTES | yes | yes | absent | Server/configuration |
| SUPABASE_SECRET_KEY | yes | yes | absent | Server/configuration |
| SUPABASE_URL | yes | yes | absent | Server/configuration |
| TRUST_CF_CONNECTING_IP | — | yes | present | Server/configuration |
| WORKSPACE_ALLOW_MIGRATION | yes | yes | present | Server/configuration |
| WORKSPACE_N8N_WORKFLOWS | yes | yes | absent | Server/configuration |
