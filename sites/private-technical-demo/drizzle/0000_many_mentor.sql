CREATE TABLE `demo_decision_operations` (
	`owner_ref` text NOT NULL,
	`operation_id` text NOT NULL,
	`payload_digest` text NOT NULL,
	`decision_id` text NOT NULL,
	PRIMARY KEY(`owner_ref`, `operation_id`),
	FOREIGN KEY (`decision_id`) REFERENCES `demo_decisions`(`decision_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `demo_decisions` (
	`decision_id` text PRIMARY KEY NOT NULL,
	`owner_ref` text NOT NULL,
	`session_id` text NOT NULL,
	`review_id` text NOT NULL,
	`version` integer NOT NULL,
	`record` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `demo_sessions`(`session_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "decisions_version" CHECK("demo_decisions"."version" > 0),
	CONSTRAINT "decisions_json" CHECK(json_valid("demo_decisions"."record"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `decisions_owner_review_version` ON `demo_decisions` (`owner_ref`,`review_id`,`version`);--> statement-breakpoint
CREATE TABLE `demo_guards` (
	`token` text PRIMARY KEY NOT NULL,
	`ok` integer NOT NULL,
	CONSTRAINT "guard_must_pass" CHECK("demo_guards"."ok" = 1)
);
--> statement-breakpoint
CREATE TABLE `demo_records` (
	`kind` text NOT NULL,
	`record_id` text NOT NULL,
	`session_id` text NOT NULL,
	`record` text NOT NULL,
	PRIMARY KEY(`kind`, `record_id`),
	FOREIGN KEY (`session_id`) REFERENCES `demo_sessions`(`session_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "records_json" CHECK(json_valid("demo_records"."record"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `records_kind_session` ON `demo_records` (`kind`,`session_id`);--> statement-breakpoint
CREATE TABLE `demo_sessions` (
	`session_id` text PRIMARY KEY NOT NULL,
	`owner_ref` text NOT NULL,
	`operation_id` text NOT NULL,
	`payload_digest` text NOT NULL,
	`fixture_id` text NOT NULL,
	`r2_key` text NOT NULL,
	`state` text NOT NULL,
	`version` integer NOT NULL,
	`created_at` integer NOT NULL,
	`session_record` text NOT NULL,
	`binding` text,
	`result` text,
	CONSTRAINT "sessions_state" CHECK("demo_sessions"."state" IN ('PENDING','ACCEPTED')),
	CONSTRAINT "sessions_version" CHECK("demo_sessions"."version" > 0),
	CONSTRAINT "sessions_record_json" CHECK(json_valid("demo_sessions"."session_record")),
	CONSTRAINT "sessions_binding_json" CHECK("demo_sessions"."binding" IS NULL OR json_valid("demo_sessions"."binding")),
	CONSTRAINT "sessions_result_json" CHECK("demo_sessions"."result" IS NULL OR json_valid("demo_sessions"."result"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_owner_operation` ON `demo_sessions` (`owner_ref`,`operation_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_r2_key` ON `demo_sessions` (`r2_key`);