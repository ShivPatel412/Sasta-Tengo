# Studio schema inventory

Read-only live metadata. Original source schema pending.

    TABLE_NAME	ENGINE	TABLE_COLLATION
    appointments	InnoDB	utf8mb4_unicode_ci
    contacts	InnoDB	utf8mb4_unicode_ci
    education	InnoDB	utf8mb4_unicode_ci
    experience	InnoDB	utf8mb4_unicode_ci
    next_booking_mutex	InnoDB	utf8mb4_unicode_ci
    next_control_snapshot	InnoDB	utf8mb4_0900_ai_ci
    next_dashboard_preferences	InnoDB	utf8mb4_unicode_ci
    next_lead_conversations	InnoDB	utf8mb4_0900_ai_ci
    next_mail_outbox	InnoDB	utf8mb4_unicode_ci
    next_rate_limits	InnoDB	utf8mb4_unicode_ci
    next_rsvps	InnoDB	utf8mb4_0900_ai_ci
    next_sessions	InnoDB	utf8mb4_unicode_ci
    next_v7_framing_assets	InnoDB	utf8mb4_0900_ai_ci
    next_v7_framing_candidates	InnoDB	utf8mb4_0900_ai_ci
    next_v7_framing_dossiers	InnoDB	utf8mb4_0900_ai_ci
    next_v7_framing_events	InnoDB	utf8mb4_0900_ai_ci
    next_v7_framing_heads	InnoDB	utf8mb4_0900_ai_ci
    next_v7_source_requests	InnoDB	utf8mb4_0900_ai_ci
    next_workflow_runs	InnoDB	utf8mb4_0900_ai_ci
    next_workspace_tasks	InnoDB	utf8mb4_0900_ai_ci
    project_automation_drafts	InnoDB	utf8mb4_unicode_ci
    project_types	InnoDB	utf8mb4_unicode_ci
    projects	InnoDB	utf8mb4_unicode_ci
    services	InnoDB	utf8mb4_unicode_ci
    shiv_whatsapp_leads	InnoDB	utf8mb4_unicode_ci
    shiv_whatsapp_message_claims	InnoDB	utf8mb4_unicode_ci
    studio_album_photos	InnoDB	utf8mb4_0900_ai_ci
    studio_albums	InnoDB	utf8mb4_0900_ai_ci
    studio_drafts	InnoDB	utf8mb4_0900_ai_ci
    studio_job_events	InnoDB	utf8mb4_0900_ai_ci
    studio_jobs	InnoDB	utf8mb4_0900_ai_ci
    studio_photos	InnoDB	utf8mb4_0900_ai_ci
    studio_post_history	InnoDB	utf8mb4_0900_ai_ci
    studio_settings	InnoDB	utf8mb4_0900_ai_ci
    users	InnoDB	utf8mb4_unicode_ci
    TABLE_NAME	COLUMN_NAME	COLUMN_TYPE	IS_NULLABLE	EXTRA
    appointments	id	bigint unsigned	NO	auto_increment
    appointments	service_id	bigint unsigned	YES
    appointments	client_name	varchar(255)	NO
    appointments	client_email	varchar(255)	NO
    appointments	client_phone	varchar(20)	NO
    appointments	appointment_date	datetime	YES
    appointments	notes	text	YES
    appointments	request_data	longtext	YES
    appointments	status	varchar(20)	NO
    appointments	lead_status	varchar(20)	NO
    appointments	admin_notes	text	YES
    appointments	created_at	datetime	NO
    appointments	updated_at	datetime	NO
    contacts	id	bigint unsigned	NO	auto_increment
    contacts	name	varchar(255)	NO
    contacts	email	varchar(255)	NO
    contacts	phone	varchar(20)	YES
    contacts	subject	varchar(255)	NO
    contacts	message	text	NO
    contacts	is_read	tinyint unsigned	NO
    contacts	lead_status	varchar(20)	NO
    contacts	admin_notes	text	YES
    contacts	created_at	datetime	NO
    contacts	updated_at	datetime	NO
    education	id	bigint unsigned	NO	auto_increment
    education	degree	varchar(255)	NO
    education	institution	varchar(255)	NO
    education	field_of_study	varchar(255)	YES
    education	start_year	smallint unsigned	NO
    education	end_year	smallint unsigned	YES
    education	is_current	tinyint unsigned	NO
    education	description	text	YES
    education	gpa	varchar(20)	YES
    education	order	int unsigned	NO
    education	created_at	datetime	NO
    education	updated_at	datetime	NO
    experience	id	bigint unsigned	NO	auto_increment
    experience	title	varchar(255)	NO
    experience	company	varchar(255)	NO
    experience	logo	varchar(2048)	YES
    experience	website	varchar(2048)	YES
    experience	location	varchar(255)	YES
    experience	start_date	date	NO
    experience	end_date	date	YES
    experience	is_current	tinyint unsigned	NO
    experience	description	text	NO
    experience	summary	varchar(1000)	YES
    experience	highlights	longtext	YES
    experience	technologies	longtext	YES
    experience	order	int unsigned	NO
    experience	created_at	datetime	NO
    experience	updated_at	datetime	NO
    next_booking_mutex	id	int	NO
    next_control_snapshot	id	tinyint unsigned	NO
    next_control_snapshot	collected_ms	bigint unsigned	NO
    next_control_snapshot	payload	json	NO
    next_dashboard_preferences	user_id	bigint unsigned	NO
    next_dashboard_preferences	primary_color	char(7)	NO
    next_dashboard_preferences	secondary_color	char(7)	NO
    next_dashboard_preferences	updated_at	datetime	NO
    next_dashboard_preferences	font_style	varchar(16)	NO
    next_dashboard_preferences	text_size	tinyint unsigned	NO
    next_dashboard_preferences	heading_size	tinyint unsigned	NO
    next_dashboard_preferences	dark_color	char(7)	YES
    next_dashboard_preferences	white_color	char(7)	YES
    next_lead_conversations	id	char(36)	NO
    next_lead_conversations	resource	enum('contacts','appointments')	NO
    next_lead_conversations	record_id	bigint unsigned	NO
    next_lead_conversations	phone	varchar(16)	NO
    next_lead_conversations	consent_version	varchar(64)	NO
    next_lead_conversations	consented_at	datetime	NO
    next_lead_conversations	state	enum('queued','dispatching','accepted','uncertain','collecting','appointment_requested','human_takeover','opted_out','error')	NO
    next_lead_conversations	version	int unsigned	NO
    next_lead_conversations	preferred_call_at	datetime	YES
    next_lead_conversations	timezone	varchar(80)	YES
    next_lead_conversations	created_at	datetime	NO
    next_lead_conversations	updated_at	datetime	NO
    next_mail_outbox	id	bigint unsigned	NO	auto_increment
    next_mail_outbox	kind	varchar(20)	NO
    next_mail_outbox	record_id	bigint unsigned	NO
    next_mail_outbox	attempts	int unsigned	NO
    next_mail_outbox	created_at	datetime	NO
    next_mail_outbox	locked_until	datetime	YES
    next_mail_outbox	admin_sent_at	datetime	YES
    next_mail_outbox	sent_at	datetime	YES
    next_rate_limits	bucket	char(64)	NO
    next_rate_limits	hits	int unsigned	NO
    next_rate_limits	expires_at	datetime	NO
    next_rsvps	id	bigint unsigned	NO	auto_increment
    next_rsvps	request_id	char(36)	NO
    next_rsvps	payload	json	NO
    next_rsvps	created_at	datetime	NO
    next_rsvps	updated_at	datetime	NO
    next_sessions	token_hash	char(64)	NO
    next_sessions	user_id	bigint unsigned	NO
    next_sessions	expires_at	datetime	NO
    next_v7_framing_assets	asset_id	char(64)	NO
    next_v7_framing_assets	mime	varchar(40)	NO
    next_v7_framing_assets	bytes	mediumblob	NO
    next_v7_framing_assets	created_at	datetime	NO
    next_v7_framing_candidates	source_sha256	char(64)	NO
    next_v7_framing_candidates	revision_id	varchar(160)	NO
    next_v7_framing_candidates	candidate_id	varchar(160)	NO
    next_v7_framing_candidates	dossier_digest	char(64)	NO
    next_v7_framing_candidates	event_sequence	bigint unsigned	NO
    next_v7_framing_dossiers	dossier_digest	char(64)	NO
    next_v7_framing_dossiers	source_sha256	char(64)	NO
    next_v7_framing_dossiers	revision_id	varchar(160)	NO
    next_v7_framing_dossiers	candidate_id	varchar(160)	NO
    next_v7_framing_dossiers	payload	longtext	NO
    next_v7_framing_dossiers	created_at	datetime	NO
    next_v7_framing_events	sequence	bigint unsigned	NO	auto_increment
    next_v7_framing_events	event_id	char(36)	NO
    next_v7_framing_events	idempotency_key	char(36)	NO
    next_v7_framing_events	source_sha256	char(64)	NO
    next_v7_framing_events	revision_id	varchar(160)	NO
    next_v7_framing_events	candidate_id	varchar(160)	NO
    next_v7_framing_events	payload	longtext	NO
    next_v7_framing_events	created_at	datetime	NO
    next_v7_framing_heads	source_sha256	char(64)	NO
    next_v7_framing_heads	revision_id	varchar(160)	NO
    next_v7_framing_heads	revision_digest	char(64)	NO
    next_v7_framing_heads	status	varchar(40)	NO
    next_v7_framing_heads	updated_at	datetime	NO
    next_v7_source_requests	request_id	char(36)	NO
    next_v7_source_requests	owner_id	bigint unsigned	NO
    next_v7_source_requests	video_id	char(11)	NO
    next_v7_source_requests	source_url	varchar(160)	NO
    next_v7_source_requests	rights_confirmed	tinyint(1)	NO
    next_v7_source_requests	state	varchar(64)	NO
    next_v7_source_requests	created_at	datetime	NO
    next_workflow_runs	request_id	char(36)	NO
    next_workflow_runs	owner_id	bigint unsigned	NO
    next_workflow_runs	workflow_id	varchar(128)	NO
    next_workflow_runs	state	enum('dispatching','accepted','rejected','uncertain')	NO
    next_workflow_runs	created_at	datetime	NO
    next_workspace_tasks	id	bigint unsigned	NO	auto_increment
    next_workspace_tasks	owner_id	bigint unsigned	NO
    next_workspace_tasks	title	varchar(255)	NO
    next_workspace_tasks	description	text	NO
    next_workspace_tasks	project_name	varchar(255)	NO
    next_workspace_tasks	status	enum('todo','in_progress','review','done')	NO
    next_workspace_tasks	priority	enum('low','normal','high')	NO
    next_workspace_tasks	due_date	date	YES
    next_workspace_tasks	version	int unsigned	NO
    next_workspace_tasks	created_at	datetime	NO
    next_workspace_tasks	updated_at	datetime	NO
    project_automation_drafts	id	bigint unsigned	NO	auto_increment
    project_automation_drafts	repository	varchar(150)	NO
    project_automation_drafts	revision	char(64)	NO
    project_automation_drafts	payload	json	NO
    project_automation_drafts	provenance	json	NO
    project_automation_drafts	status	varchar(20)	NO
    project_automation_drafts	project_id	bigint unsigned	YES
    project_automation_drafts	project_updated_at	datetime	YES
    project_automation_drafts	reviewed_by	bigint unsigned	YES
    project_automation_drafts	created_at	datetime	NO
    project_automation_drafts	updated_at	datetime	NO
    project_types	id	bigint unsigned	NO	auto_increment
    project_types	name	varchar(80)	NO
    project_types	category	varchar(80)	NO
    project_types	created_at	datetime	NO
    project_types	updated_at	datetime	NO
    projects	id	bigint unsigned	NO	auto_increment
    projects	title	varchar(255)	NO
    projects	description	text	NO
    projects	image	varchar(2048)	YES
    projects	poster	varchar(2048)	YES
    projects	gallery	longtext	YES
    projects	technologies	longtext	YES
    projects	github_url	varchar(2048)	YES
    projects	live_url	varchar(2048)	YES
    projects	category	varchar(80)	NO
    projects	is_featured	tinyint unsigned	NO
    projects	order	int unsigned	NO
    projects	created_at	datetime	NO
    projects	updated_at	datetime	NO
    services	id	bigint unsigned	NO	auto_increment
    services	title	varchar(255)	NO
    services	description	text	NO
    services	price	decimal(10,2)	YES
    services	duration	int unsigned	YES
    services	icon	varchar(255)	YES
    services	is_active	tinyint unsigned	NO
    services	created_at	datetime	NO
    services	updated_at	datetime	NO
    shiv_whatsapp_leads	sender	varchar(20)	NO
    shiv_whatsapp_leads	name	varchar(255)	NO
    shiv_whatsapp_leads	service	varchar(255)	NO
    shiv_whatsapp_leads	budget	varchar(255)	NO
    shiv_whatsapp_leads	timeline	varchar(255)	NO
    shiv_whatsapp_leads	status	varchar(40)	NO
    shiv_whatsapp_leads	source	varchar(40)	NO
    shiv_whatsapp_leads	summary	text	YES
    shiv_whatsapp_leads	booking_request	text	YES
    shiv_whatsapp_leads	handoff_requested	tinyint(1)	NO
    shiv_whatsapp_leads	follow_up_at	datetime	YES
    shiv_whatsapp_leads	last_message_id	varchar(191)	NO
    shiv_whatsapp_leads	created_at	datetime	NO	DEFAULT_GENERATED
    shiv_whatsapp_leads	updated_at	datetime	NO	DEFAULT_GENERATED on update CURRENT_TIMESTAMP
    shiv_whatsapp_message_claims	message_id	varchar(191)	NO
    shiv_whatsapp_message_claims	sender	varchar(20)	NO
    shiv_whatsapp_message_claims	claimed_at	datetime	NO	DEFAULT_GENERATED
    studio_album_photos	album_id	char(36)	NO
    studio_album_photos	photo_id	char(36)	NO
    studio_albums	id	char(36)	NO
    studio_albums	owner_id	bigint unsigned	NO
    studio_albums	name	varchar(100)	NO
    studio_albums	created_at	datetime	NO	DEFAULT_GENERATED
    studio_drafts	id	char(36)	NO
    studio_drafts	owner_id	bigint unsigned	NO
    studio_drafts	revision	int	NO
    studio_drafts	status	varchar(20)	NO
    studio_drafts	payload	json	NO
    studio_drafts	created_at	datetime	NO	DEFAULT_GENERATED
    studio_drafts	updated_at	datetime	NO	DEFAULT_GENERATED
    studio_job_events	id	bigint unsigned	NO	auto_increment
    studio_job_events	job_id	char(36)	NO
    studio_job_events	state	varchar(30)	NO
    studio_job_events	created_at	datetime	NO	DEFAULT_GENERATED
    studio_jobs	id	char(36)	NO
    studio_jobs	owner_id	bigint unsigned	NO
    studio_jobs	draft_id	char(36)	NO
    studio_jobs	draft_revision	int	NO
    studio_jobs	state	varchar(30)	NO
    studio_jobs	attempt	int	NO
    studio_jobs	request	json	NO
    studio_jobs	result	json	YES
    studio_jobs	error	varchar(300)	YES
    studio_jobs	deadline_ms	bigint unsigned	NO
    studio_jobs	created_at	datetime	NO	DEFAULT_GENERATED
    studio_jobs	updated_at	datetime	NO	DEFAULT_GENERATED
    studio_photos	id	char(36)	NO
    studio_photos	owner_id	bigint unsigned	NO
    studio_photos	sha256	char(64)	NO
    studio_photos	dhash	char(16)	NO
    studio_photos	storage_key	varchar(512)	NO
    studio_photos	metadata	json	NO
    studio_photos	created_at	datetime	NO	DEFAULT_GENERATED
    studio_post_history	id	char(36)	NO
    studio_post_history	owner_id	bigint unsigned	NO
    studio_post_history	draft_id	char(36)	NO
    studio_post_history	instagram_media_id	varchar(100)	NO
    studio_post_history	photo_ids	json	NO
    studio_post_history	published_at	datetime	NO
    studio_settings	owner_id	bigint unsigned	NO
    studio_settings	payload	json	NO
    users	id	bigint unsigned	NO	auto_increment
    users	name	varchar(255)	NO
    users	email	varchar(255)	NO
    users	password	varchar(255)	NO
    users	created_at	datetime	NO
    users	updated_at	datetime	NO
    TABLE_NAME	INDEX_NAME	NON_UNIQUE	SEQ_IN_INDEX	COLUMN_NAME	SUB_PART	INDEX_TYPE
    appointments	appointments_created	1	1	created_at	NULL	BTREE
    appointments	appointments_lead	1	1	lead_status	NULL	BTREE
    appointments	appointments_service_fk	1	1	service_id	NULL	BTREE
    appointments	appointments_slot	1	1	appointment_date	NULL	BTREE
    appointments	appointments_slot	1	2	status	NULL	BTREE
    appointments	PRIMARY	0	1	id	NULL	BTREE
    contacts	contacts_created	1	1	created_at	NULL	BTREE
    contacts	contacts_email	1	1	email	NULL	BTREE
    contacts	contacts_lead	1	1	lead_status	NULL	BTREE
    contacts	PRIMARY	0	1	id	NULL	BTREE
    education	PRIMARY	0	1	id	NULL	BTREE
    experience	PRIMARY	0	1	id	NULL	BTREE
    next_booking_mutex	PRIMARY	0	1	id	NULL	BTREE
    next_control_snapshot	PRIMARY	0	1	id	NULL	BTREE
    next_dashboard_preferences	PRIMARY	0	1	user_id	NULL	BTREE
    next_lead_conversations	dispatch_queue	1	1	state	NULL	BTREE
    next_lead_conversations	dispatch_queue	1	2	created_at	NULL	BTREE
    next_lead_conversations	lead_source	0	1	resource	NULL	BTREE
    next_lead_conversations	lead_source	0	2	record_id	NULL	BTREE
    next_lead_conversations	PRIMARY	0	1	id	NULL	BTREE
    next_mail_outbox	PRIMARY	0	1	id	NULL	BTREE
    next_mail_outbox	sent_at	1	1	sent_at	NULL	BTREE
    next_mail_outbox	sent_at	1	2	attempts	NULL	BTREE
    next_rate_limits	expires_at	1	1	expires_at	NULL	BTREE
    next_rate_limits	PRIMARY	0	1	bucket	NULL	BTREE
    next_rsvps	PRIMARY	0	1	id	NULL	BTREE
    next_rsvps	rsvps_request_unique	0	1	request_id	NULL	BTREE
    next_sessions	expires_at	1	1	expires_at	NULL	BTREE
    next_sessions	PRIMARY	0	1	token_hash	NULL	BTREE
    next_sessions	user_id	1	1	user_id	NULL	BTREE
    next_v7_framing_assets	PRIMARY	0	1	asset_id	NULL	BTREE
    next_v7_framing_candidates	PRIMARY	0	1	source_sha256	NULL	BTREE
    next_v7_framing_candidates	PRIMARY	0	2	revision_id	NULL	BTREE
    next_v7_framing_candidates	PRIMARY	0	3	candidate_id	NULL	BTREE
    next_v7_framing_dossiers	PRIMARY	0	1	dossier_digest	NULL	BTREE
    next_v7_framing_dossiers	v7_dossier_source	1	1	source_sha256	NULL	BTREE
    next_v7_framing_dossiers	v7_dossier_source	1	2	revision_id	NULL	BTREE
    next_v7_framing_dossiers	v7_dossier_source	1	3	candidate_id	NULL	BTREE
    next_v7_framing_events	event_id	0	1	event_id	NULL	BTREE
    next_v7_framing_events	idempotency_key	0	1	idempotency_key	NULL	BTREE
    next_v7_framing_events	PRIMARY	0	1	sequence	NULL	BTREE
    next_v7_framing_events	v7_review_events	1	1	source_sha256	NULL	BTREE
    next_v7_framing_events	v7_review_events	1	2	sequence	NULL	BTREE
    next_v7_framing_heads	PRIMARY	0	1	source_sha256	NULL	BTREE
    next_v7_source_requests	PRIMARY	0	1	request_id	NULL	BTREE
    next_v7_source_requests	v7_owner_source	0	1	owner_id	NULL	BTREE
    next_v7_source_requests	v7_owner_source	0	2	video_id	NULL	BTREE
    next_workflow_runs	owner_id	1	1	owner_id	NULL	BTREE
    next_workflow_runs	owner_id	1	2	created_at	NULL	BTREE
    next_workflow_runs	PRIMARY	0	1	request_id	NULL	BTREE
    next_workspace_tasks	owner_id	1	1	owner_id	NULL	BTREE
    next_workspace_tasks	owner_id	1	2	status	NULL	BTREE
    next_workspace_tasks	owner_id	1	3	id	NULL	BTREE
    next_workspace_tasks	PRIMARY	0	1	id	NULL	BTREE
    project_automation_drafts	automation_repository	0	1	repository	NULL	BTREE
    project_automation_drafts	PRIMARY	0	1	id	NULL	BTREE
    project_types	PRIMARY	0	1	id	NULL	BTREE
    project_types	project_types_category_unique	0	1	category	NULL	BTREE
    projects	PRIMARY	0	1	id	NULL	BTREE
    projects	projects_category	1	1	category	NULL	BTREE
    projects	projects_featured	1	1	is_featured	NULL	BTREE
    services	PRIMARY	0	1	id	NULL	BTREE
    shiv_whatsapp_leads	idx_leads_followup	1	1	follow_up_at	NULL	BTREE
    shiv_whatsapp_leads	idx_leads_followup	1	2	status	NULL	BTREE
    shiv_whatsapp_leads	idx_leads_status	1	1	status	NULL	BTREE
    shiv_whatsapp_leads	idx_leads_updated	1	1	updated_at	NULL	BTREE
    shiv_whatsapp_leads	PRIMARY	0	1	sender	NULL	BTREE
    shiv_whatsapp_message_claims	idx_claim_sender_time	1	1	sender	NULL	BTREE
    shiv_whatsapp_message_claims	idx_claim_sender_time	1	2	claimed_at	NULL	BTREE
    shiv_whatsapp_message_claims	PRIMARY	0	1	message_id	NULL	BTREE
    studio_album_photos	PRIMARY	0	1	album_id	NULL	BTREE
    studio_album_photos	PRIMARY	0	2	photo_id	NULL	BTREE
    studio_albums	PRIMARY	0	1	id	NULL	BTREE
    studio_albums	studio_album_owner	1	1	owner_id	NULL	BTREE
    studio_drafts	PRIMARY	0	1	id	NULL	BTREE
    studio_drafts	studio_draft_owner	1	1	owner_id	NULL	BTREE
    studio_drafts	studio_draft_owner	1	2	updated_at	NULL	BTREE
    studio_job_events	PRIMARY	0	1	id	NULL	BTREE
    studio_job_events	studio_event_job	1	1	job_id	NULL	BTREE
    studio_jobs	PRIMARY	0	1	id	NULL	BTREE
    studio_jobs	studio_job_owner	1	1	owner_id	NULL	BTREE
    studio_jobs	studio_job_state	1	1	state	NULL	BTREE
    studio_jobs	studio_job_state	1	2	deadline_ms	NULL	BTREE
    studio_photos	PRIMARY	0	1	id	NULL	BTREE
    studio_photos	studio_photo_hash	0	1	owner_id	NULL	BTREE
    studio_photos	studio_photo_hash	0	2	sha256	NULL	BTREE
    studio_photos	studio_photo_owner	1	1	owner_id	NULL	BTREE
    studio_photos	studio_photo_owner	1	2	created_at	NULL	BTREE
    studio_post_history	PRIMARY	0	1	id	NULL	BTREE
    studio_post_history	studio_published_media	0	1	instagram_media_id	NULL	BTREE
    studio_settings	PRIMARY	0	1	owner_id	NULL	BTREE
    users	PRIMARY	0	1	id	NULL	BTREE
    users	users_email_unique	0	1	email	NULL	BTREE
    TABLE_NAME	CONSTRAINT_NAME	CONSTRAINT_TYPE	COLUMN_NAME	REFERENCED_TABLE_NAME	REFERENCED_COLUMN_NAME
    appointments	appointments_chk_1	CHECK	NULL	NULL	NULL
    appointments	appointments_service_fk	FOREIGN KEY	service_id	services	id
    appointments	PRIMARY	PRIMARY KEY	id	NULL	NULL
    contacts	PRIMARY	PRIMARY KEY	id	NULL	NULL
    education	PRIMARY	PRIMARY KEY	id	NULL	NULL
    experience	experience_chk_1	CHECK	NULL	NULL	NULL
    experience	experience_chk_2	CHECK	NULL	NULL	NULL
    experience	PRIMARY	PRIMARY KEY	id	NULL	NULL
    next_booking_mutex	PRIMARY	PRIMARY KEY	id	NULL	NULL
    next_control_snapshot	PRIMARY	PRIMARY KEY	id	NULL	NULL
    next_dashboard_preferences	PRIMARY	PRIMARY KEY	user_id	NULL	NULL
    next_lead_conversations	lead_source	UNIQUE	resource	NULL	NULL
    next_lead_conversations	lead_source	UNIQUE	record_id	NULL	NULL
    next_lead_conversations	PRIMARY	PRIMARY KEY	id	NULL	NULL
    next_mail_outbox	PRIMARY	PRIMARY KEY	id	NULL	NULL
    next_rate_limits	PRIMARY	PRIMARY KEY	bucket	NULL	NULL
    next_rsvps	PRIMARY	PRIMARY KEY	id	NULL	NULL
    next_rsvps	rsvps_request_unique	UNIQUE	request_id	NULL	NULL
    next_sessions	PRIMARY	PRIMARY KEY	token_hash	NULL	NULL
    next_v7_framing_assets	PRIMARY	PRIMARY KEY	asset_id	NULL	NULL
    next_v7_framing_candidates	PRIMARY	PRIMARY KEY	source_sha256	NULL	NULL
    next_v7_framing_candidates	PRIMARY	PRIMARY KEY	revision_id	NULL	NULL
    next_v7_framing_candidates	PRIMARY	PRIMARY KEY	candidate_id	NULL	NULL
    next_v7_framing_dossiers	PRIMARY	PRIMARY KEY	dossier_digest	NULL	NULL
    next_v7_framing_events	event_id	UNIQUE	event_id	NULL	NULL
    next_v7_framing_events	idempotency_key	UNIQUE	idempotency_key	NULL	NULL
    next_v7_framing_events	PRIMARY	PRIMARY KEY	sequence	NULL	NULL
    next_v7_framing_heads	PRIMARY	PRIMARY KEY	source_sha256	NULL	NULL
    next_v7_source_requests	PRIMARY	PRIMARY KEY	request_id	NULL	NULL
    next_v7_source_requests	v7_owner_source	UNIQUE	owner_id	NULL	NULL
    next_v7_source_requests	v7_owner_source	UNIQUE	video_id	NULL	NULL
    next_workflow_runs	PRIMARY	PRIMARY KEY	request_id	NULL	NULL
    next_workspace_tasks	PRIMARY	PRIMARY KEY	id	NULL	NULL
    project_automation_drafts	automation_repository	UNIQUE	repository	NULL	NULL
    project_automation_drafts	PRIMARY	PRIMARY KEY	id	NULL	NULL
    project_types	PRIMARY	PRIMARY KEY	id	NULL	NULL
    project_types	project_types_category_unique	UNIQUE	category	NULL	NULL
    projects	PRIMARY	PRIMARY KEY	id	NULL	NULL
    projects	projects_chk_1	CHECK	NULL	NULL	NULL
    projects	projects_chk_2	CHECK	NULL	NULL	NULL
    services	PRIMARY	PRIMARY KEY	id	NULL	NULL
    shiv_whatsapp_leads	PRIMARY	PRIMARY KEY	sender	NULL	NULL
    shiv_whatsapp_message_claims	PRIMARY	PRIMARY KEY	message_id	NULL	NULL
    studio_album_photos	PRIMARY	PRIMARY KEY	album_id	NULL	NULL
    studio_album_photos	PRIMARY	PRIMARY KEY	photo_id	NULL	NULL
    studio_albums	PRIMARY	PRIMARY KEY	id	NULL	NULL
    studio_drafts	PRIMARY	PRIMARY KEY	id	NULL	NULL
    studio_job_events	PRIMARY	PRIMARY KEY	id	NULL	NULL
    studio_jobs	PRIMARY	PRIMARY KEY	id	NULL	NULL
    studio_photos	PRIMARY	PRIMARY KEY	id	NULL	NULL
    studio_photos	studio_photo_hash	UNIQUE	owner_id	NULL	NULL
    studio_photos	studio_photo_hash	UNIQUE	sha256	NULL	NULL
    studio_post_history	PRIMARY	PRIMARY KEY	id	NULL	NULL
    studio_post_history	studio_published_media	UNIQUE	instagram_media_id	NULL	NULL
    studio_settings	PRIMARY	PRIMARY KEY	owner_id	NULL	NULL
    users	PRIMARY	PRIMARY KEY	id	NULL	NULL
    users	users_email_unique	UNIQUE	email	NULL	NULL

## Historical local migration evidence

The pre-ST-05B schema file declares 25 tables. The fixed ST-05B input declares 10 additions. Live Studio contains 35 base tables. The pre-migration file is a local schema reference. A source migration ledger and original production schema are unavailable.
