# MD-02-01 CRM audit

The dashboard already has a unified Forms inbox, record editors, a CRM board and
administrator session protection. The public contacts endpoint stores website
and landing-page messages in contacts. Landing pages use the existing subject
prefix. The public project-request and appointment endpoints share appointments.
Project requests carry request_data, while bookings carry appointment_date and
a service_id foreign key to services. Resource and ID together identify a
submission. There is no contact-to-appointment foreign key.

GET /api/admin/forms and GET /api/admin/crm return data, count and page. Existing
source, search and stage parameters remain supported. GET/PUT /api/admin/contacts/:id
and /appointments/:id use the existing detail editors. PATCH
/api/admin/crm/:resource/:id changes new/contacted/qualified/closed lead status.
Appointments additionally use pending/confirmed/completed/cancelled. Contacts
have persisted is_read. Neither source has a general archived state.

Public submissions validate payloads, persist outbox entries atomically, and
use the existing contact deduplication and booking mutex. Optional consent
creates a next_lead_conversations record keyed by resource and record_id. Its
preferred_call_at and appointment_requested state describe requested follow-ups.
WhatsApp and standalone event RSVP keep their existing separate workflows and
identities. They do not enter this CRM inbox.

Source review found no date controls, generic service labels for distinct
request/booking records, no aggregate CRM overview, and no manual contact
profile editing. Contact creation will use an additive origin flag to keep
manual entries out of the submissions count. Related entries will be labelled
as email/phone matches because identity is not established by this schema.
