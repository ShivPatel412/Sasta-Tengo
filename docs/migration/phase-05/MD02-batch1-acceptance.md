# MD-02 Batch 1 acceptance

| Task | Result | Evidence |
| --- | --- | --- |
| MD-02-01 CRM audit | PASS | [Contracts and relationships](MD02-crm-audit.md) |
| MD-02-02 CRM overview | PASS | Isolated API counts and Chromium overview at desktop, tablet and mobile widths |
| MD-02-03 Submission inbox | PASS | Four source fixtures, preserved source/ID pairs, UTC day boundaries, stage updates, detail readback and 101-row pagination |
| MD-02-04 Contacts | PASS | Authenticated create and edit, explicit duplicate warning, related-record matches and retained original submission answers |

The CRM reuses the existing Forms and legacy CRM routes, editors, contact and
appointment tables, authenticated write protections and MD-01 design primitives.
Contact profile edits change name, email and phone. Original message, subject,
source ID and existing status fields remain available. The contact list omits
delete actions. Existing pre-Batch API contracts for deletion were left intact.

Migration 022 adds contacts.is_manual with a default of zero. Apply it to
the existing MySQL schema before using this candidate. It was applied only
to disposable MySQL. Manual contacts count toward contacts, never toward form
submissions or new-submission notifications. Existing contact-to-appointment
ties are limited to labelled email or normalized-phone matches. Follow-up
counts cover the existing requested-call state. Standalone RSVP and WhatsApp
remain separate. The form management shortcut opens the existing form inbox
and controls. Form builders, contact merging and inferred conversion metrics
are outside this batch.

## Executed checks

- 404 Node tests passed (400 baseline and four new tests). The affected CRM and
  database-setup tests passed after the final fixes.
- 45 isolated HTTP assertions passed. A separate 101-row fixture verified
  a 100 + 1 split without duplicate source IDs. No email/outreach queue entries.
- Three Chromium scenarios passed across 1440, 768 and 390 px. They covered
  desktop contact creation/editing, source/date filters, inert stored text,
  original submission detail, tablet and mobile overflow and theme persistence.
- Next.js compilation, cached Docker build and isolated app startup passed.
  The image was rebuilt after a verified mobile overflow defect.
- Candidate image: sha256:a6cab7d745ef9627f75399b28c2716e5e44ae1676399d4395f1de201a4b80ea9
- Source checkpoint: f54d5c4ec049a7519d29ebd56c332bc35621d5b1

The test network had no published ports. Writes used synthetic MySQL and
email delivery and automatic publication were disabled. Production Studio,
MySQL and n8n image IDs and start times matched before and after. This check
used Docker metadata only. Task containers and their internal network were
removed. No push, deployment, production SQL, backup changes or workflow
operations occurred.

Next task is MD-02 Batch 2 when assigned.
