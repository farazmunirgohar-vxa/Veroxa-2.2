CREATE TRIGGER image_assessment_no_update BEFORE UPDATE ON demo_image_assessments BEGIN SELECT RAISE(ABORT,'immutable assessment'); END;
--> statement-breakpoint
CREATE TRIGGER image_assessment_no_delete BEFORE DELETE ON demo_image_assessments BEGIN SELECT RAISE(ABORT,'immutable assessment'); END;
--> statement-breakpoint
CREATE TRIGGER image_preview_no_update BEFORE UPDATE ON demo_image_previews BEGIN SELECT RAISE(ABORT,'immutable preview'); END;
--> statement-breakpoint
CREATE TRIGGER image_preview_no_delete BEFORE DELETE ON demo_image_previews BEGIN SELECT RAISE(ABORT,'immutable preview'); END;
--> statement-breakpoint
CREATE TRIGGER image_audit_no_update BEFORE UPDATE ON demo_image_audit BEGIN SELECT RAISE(ABORT,'immutable audit'); END;
--> statement-breakpoint
CREATE TRIGGER image_audit_no_delete BEFORE DELETE ON demo_image_audit BEGIN SELECT RAISE(ABORT,'immutable audit'); END;
--> statement-breakpoint
CREATE TRIGGER preview_operation_no_update BEFORE UPDATE ON demo_preview_operations BEGIN SELECT RAISE(ABORT,'immutable preview operation'); END;
--> statement-breakpoint
CREATE TRIGGER preview_operation_no_delete BEFORE DELETE ON demo_preview_operations BEGIN SELECT RAISE(ABORT,'immutable preview operation'); END;
