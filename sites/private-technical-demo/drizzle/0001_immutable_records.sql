-- Append-only technical evidence. Generated custom migration, schema-only.
CREATE TRIGGER demo_records_no_update BEFORE UPDATE ON demo_records BEGIN SELECT RAISE(ABORT,'immutable record'); END;
--> statement-breakpoint
CREATE TRIGGER demo_records_no_delete BEFORE DELETE ON demo_records BEGIN SELECT RAISE(ABORT,'immutable record'); END;
--> statement-breakpoint
CREATE TRIGGER demo_decisions_no_update BEFORE UPDATE ON demo_decisions BEGIN SELECT RAISE(ABORT,'immutable decision'); END;
--> statement-breakpoint
CREATE TRIGGER demo_decisions_no_delete BEFORE DELETE ON demo_decisions BEGIN SELECT RAISE(ABORT,'immutable decision'); END;
--> statement-breakpoint
CREATE TRIGGER demo_operations_no_update BEFORE UPDATE ON demo_decision_operations BEGIN SELECT RAISE(ABORT,'immutable operation'); END;
--> statement-breakpoint
CREATE TRIGGER demo_operations_no_delete BEFORE DELETE ON demo_decision_operations BEGIN SELECT RAISE(ABORT,'immutable operation'); END;
