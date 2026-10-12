CREATE TABLE `demo_image_assessments` (
	`session_id` text PRIMARY KEY NOT NULL,
	`owner_ref` text NOT NULL,
	`assessment_id` text NOT NULL,
	`record` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `demo_sessions`(`session_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "assessment_json" CHECK(json_valid("demo_image_assessments"."record"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `demo_image_assessments_assessment_id_unique` ON `demo_image_assessments` (`assessment_id`);--> statement-breakpoint
CREATE TABLE `demo_image_audit` (
	`preview_id` text PRIMARY KEY NOT NULL,
	`record` text NOT NULL,
	FOREIGN KEY (`preview_id`) REFERENCES `demo_image_previews`(`preview_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "image_audit_json" CHECK(json_valid("demo_image_audit"."record"))
);
--> statement-breakpoint
CREATE TABLE `demo_image_permissions` (
	`session_id` text PRIMARY KEY NOT NULL,
	`owner_ref` text NOT NULL,
	`revision` integer NOT NULL,
	`processing` integer NOT NULL,
	`internal_review` integer NOT NULL,
	`crop_resize` integer NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `demo_sessions`(`session_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "image_revision" CHECK("demo_image_permissions"."revision">0),
	CONSTRAINT "image_processing" CHECK("demo_image_permissions"."processing" IN (0,1)),
	CONSTRAINT "image_review" CHECK("demo_image_permissions"."internal_review" IN (0,1)),
	CONSTRAINT "image_crop" CHECK("demo_image_permissions"."crop_resize" IN (0,1)),
	CONSTRAINT "image_expiry" CHECK("demo_image_permissions"."expires_at">0)
);
--> statement-breakpoint
CREATE TABLE `demo_image_previews` (
	`session_id` text PRIMARY KEY NOT NULL,
	`owner_ref` text NOT NULL,
	`preview_id` text NOT NULL,
	`record` text NOT NULL,
	`png` blob NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `demo_sessions`(`session_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "preview_json" CHECK(json_valid("demo_image_previews"."record")),
	CONSTRAINT "preview_png_bound" CHECK(typeof("demo_image_previews"."png")='blob' AND length("demo_image_previews"."png")>0 AND length("demo_image_previews"."png")<=131072)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `demo_image_previews_preview_id_unique` ON `demo_image_previews` (`preview_id`);--> statement-breakpoint
CREATE TABLE `demo_preview_operations` (
	`owner_ref` text NOT NULL,
	`operation_id` text NOT NULL,
	`payload_digest` text NOT NULL,
	`preview_id` text NOT NULL,
	PRIMARY KEY(`owner_ref`, `operation_id`),
	FOREIGN KEY (`preview_id`) REFERENCES `demo_image_previews`(`preview_id`) ON UPDATE no action ON DELETE no action
);
