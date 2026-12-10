# MD-09 Master Settings — Final Acceptance

Date: 2026-12-09.
**PASS — MD-09 ready for separate deployment approval. No push or deployment executed.**

## Executive summary

Completed MD-09 (`MD-09-01` through `MD-09-12`) on branch `feature/phase5-md08-md09`, unifying profile settings, appearance & accessibility controls, widget customization, module navigation preferences, notification category/severity/quiet-hours settings, localization, redacted integration readouts, active session management/revocation, selective workspace data export, and system runtime information.

- **Unit & Regression Tests**: **471 PASS / 0 FAIL** (`npm test`, including `tests/md09-settings.test.mjs`).
- **Isolated MySQL 8.4 & Dual-Session HTTP Acceptance**: Verified settings persistence and optimistic concurrency (`409`), redacted integration status checks (confirming zero leaked API keys, tokens, or `DB_PASSWORD`), blocking current session revocation (`409`) while cleanly revoking secondary device sessions (`200`), and selective scoped JSON export (`/api/admin/master-settings/export?scopes=settings,jobs`).
- **Playwright Chromium Acceptance**: `/dashboard/settings` verified across Desktop (`1440x960`), Tablet (`768x900`), and Mobile (`390x844`) in Light and Dark themes (`0` page errors, `0` 5xx errors, `0` horizontal overflows).

## Implemented scope

| Task ID | Scope | Evidence |
|---|---|---|
| MD-09-01 | Settings audit | Audited `workspace-settings.jsx`, `appearance-settings.jsx`, `master-notification-preferences.jsx`, `dashboard-preferences.mjs`, `master-widget-layout.mjs`, `auth.mjs` |
| MD-09-02 | Profile management | User-scoped `display_title`, `bio_note`, and read-only server identity (`name`, `email`) |
| MD-09-03 | Appearance | Consolidated `theme_mode` (`light|dark|system`), `density` (`comfortable|compact`), `reduced_motion`, alongside color/typography preferences |
| MD-09-04 | Dashboard customization | Reused `normalizeWidgetLayout` & widget ordering/visibility in `next_master_user_settings` |
| MD-09-05 | Module preferences | Configurable `hidden_modules` UI navigation hiding without weakening API/session auth (`settings` cannot be hidden) |
| MD-09-06 | Notification settings | Persists `notification_categories`, `min_severity`, and `HH:MM` quiet hours while keeping `mail_delivery_enabled=false` |
| MD-09-07 | Localization | IANA timezone validation, `date_format`, currency (`INR|USD|...`), and `language` preferences |
| MD-09-08 | Integration status | Boolean/mode status only for GitHub, Supabase Job Hunter, Gaming worker, WhatsApp, and Mail Delivery |
| MD-09-09 | Session security | Derived SHA session references (`listSessions`, `revokeSession`) with `409` self-revoke protection |
| MD-09-10 | Data management | Scoped JSON export for selected datasets (`settings`, `tasks`, `projects`, `experiences`, `jobs`); no global destructive reset |
| MD-09-11 | System information | Package name/version, Node.js runtime, source revision, read-only state, and mail flag |
| MD-09-12 | Acceptance | Regression, dual-session MySQL/HTTP API, Chromium responsive/theme matrix passed |

## Database migration (additive, isolated test DB only)

- `scripts/032-md09-master-settings.sql`: Creates `next_master_user_settings`. Registered in `lib/database-setup.mjs` and rate limits in `lib/rate-limit.mjs` (`md09-settings-read` = 120, `md09-settings-write` = 60).

## Evidence logs

- [Part 5 Regression Output](part5/regression.txt)
- [Part 5 API Acceptance Output](part5/api-acceptance.txt)
- [Part 5 Browser Matrix](part5/browser-acceptance.txt)
