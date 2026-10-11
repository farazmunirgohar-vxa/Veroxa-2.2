CREATE TABLE `demo_human_audit` (
	`decision_id` text PRIMARY KEY NOT NULL,
	`record` text NOT NULL,
	FOREIGN KEY (`decision_id`) REFERENCES `demo_human_decisions`(`decision_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "human_audit_json" CHECK(json_valid("demo_human_audit"."record"))
);
--> statement-breakpoint
CREATE TABLE `demo_human_decisions` (
	`decision_id` text PRIMARY KEY NOT NULL,
	`owner_ref` text NOT NULL,
	`session_id` text NOT NULL,
	`version` integer NOT NULL,
	`record` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `demo_sessions`(`session_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "human_decision_version" CHECK("demo_human_decisions"."version">0),
	CONSTRAINT "human_decision_json" CHECK(json_valid("demo_human_decisions"."record"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `human_decision_session_version` ON `demo_human_decisions` (`session_id`,`version`);--> statement-breakpoint
CREATE TABLE `demo_human_operations` (
	`owner_ref` text NOT NULL,
	`operation_id` text NOT NULL,
	`payload_digest` text NOT NULL,
	`decision_id` text NOT NULL,
	`result` text NOT NULL,
	PRIMARY KEY(`owner_ref`, `operation_id`),
	FOREIGN KEY (`decision_id`) REFERENCES `demo_human_decisions`(`decision_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "human_operation_json" CHECK(json_valid("demo_human_operations"."result"))
);
--> statement-breakpoint
CREATE TABLE `demo_human_review_grants` (
	`session_id` text PRIMARY KEY NOT NULL,
	`owner_ref` text NOT NULL,
	`tenant_id` text NOT NULL,
	`actor_ref` text NOT NULL,
	`revision` integer NOT NULL,
	`can_read` integer NOT NULL,
	`can_retain` integer NOT NULL,
	`can_reject` integer NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `demo_sessions`(`session_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "human_grant_revision" CHECK("demo_human_review_grants"."revision">0),
	CONSTRAINT "human_grant_read" CHECK("demo_human_review_grants"."can_read" IN (0,1)),
	CONSTRAINT "human_grant_retain" CHECK("demo_human_review_grants"."can_retain" IN (0,1)),
	CONSTRAINT "human_grant_reject" CHECK("demo_human_review_grants"."can_reject" IN (0,1)),
	CONSTRAINT "human_grant_expiry" CHECK("demo_human_review_grants"."expires_at">0)
);

--> statement-breakpoint
CREATE TRIGGER demo_human_decisions_no_update BEFORE UPDATE ON demo_human_decisions BEGIN SELECT RAISE(ABORT, 'immutable human evidence'); END;

--> statement-breakpoint
CREATE TRIGGER demo_human_decisions_no_delete BEFORE DELETE ON demo_human_decisions BEGIN SELECT RAISE(ABORT, 'immutable human evidence'); END;

--> statement-breakpoint
CREATE TRIGGER demo_human_audit_no_update BEFORE UPDATE ON demo_human_audit BEGIN SELECT RAISE(ABORT, 'immutable human evidence'); END;

--> statement-breakpoint
CREATE TRIGGER demo_human_audit_no_delete BEFORE DELETE ON demo_human_audit BEGIN SELECT RAISE(ABORT, 'immutable human evidence'); END;

--> statement-breakpoint
CREATE TRIGGER demo_human_operations_no_update BEFORE UPDATE ON demo_human_operations BEGIN SELECT RAISE(ABORT, 'immutable human evidence'); END;

--> statement-breakpoint
CREATE TRIGGER demo_human_operations_no_delete BEFORE DELETE ON demo_human_operations BEGIN SELECT RAISE(ABORT, 'immutable human evidence'); END;
