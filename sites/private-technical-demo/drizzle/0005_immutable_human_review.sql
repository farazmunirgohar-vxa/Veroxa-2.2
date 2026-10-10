CREATE TRIGGER demo_human_decisions_no_update BEFORE UPDATE ON demo_human_decisions BEGIN SELECT RAISE(ABORT,'immutable human review evidence'); END;
--> statement-breakpoint
CREATE TRIGGER demo_human_decisions_no_delete BEFORE DELETE ON demo_human_decisions BEGIN SELECT RAISE(ABORT,'immutable human review evidence'); END;
--> statement-breakpoint
CREATE TRIGGER demo_human_audit_no_update BEFORE UPDATE ON demo_human_audit BEGIN SELECT RAISE(ABORT,'immutable human review evidence'); END;
--> statement-breakpoint
CREATE TRIGGER demo_human_audit_no_delete BEFORE DELETE ON demo_human_audit BEGIN SELECT RAISE(ABORT,'immutable human review evidence'); END;
--> statement-breakpoint
CREATE TRIGGER demo_human_operations_no_update BEFORE UPDATE ON demo_human_operations BEGIN SELECT RAISE(ABORT,'immutable human review evidence'); END;
--> statement-breakpoint
CREATE TRIGGER demo_human_operations_no_delete BEFORE DELETE ON demo_human_operations BEGIN SELECT RAISE(ABORT,'immutable human review evidence'); END;
