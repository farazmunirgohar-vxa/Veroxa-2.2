-- Additive SOURCE ONLY. Never apply to hosted databases under this task.
CREATE TABLE owner_setup_requests (
 request_id TEXT PRIMARY KEY NOT NULL,
 tenant_id TEXT NOT NULL CHECK(tenant_id LIKE 'synthetic.%'),
 owner_ref TEXT NOT NULL CHECK(length(owner_ref)=64),
 created_at INTEGER NOT NULL CHECK(created_at>0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX owner_setup_owner_tenant ON owner_setup_requests(tenant_id,owner_ref);
--> statement-breakpoint
CREATE TABLE owner_setup_versions (
 request_id TEXT NOT NULL REFERENCES owner_setup_requests(request_id),
 version INTEGER NOT NULL CHECK(version>0),
 operation_id TEXT NOT NULL,
 saved_at INTEGER NOT NULL CHECK(saved_at>0),
 record TEXT NOT NULL CHECK(json_valid(record)),
 PRIMARY KEY(request_id,version)
);
--> statement-breakpoint
CREATE TABLE owner_setup_operations (
 tenant_id TEXT NOT NULL,
 owner_ref TEXT NOT NULL,
 operation_id TEXT NOT NULL,
 input_json TEXT NOT NULL CHECK(json_valid(input_json)),
 request_id TEXT NOT NULL,
 version INTEGER NOT NULL,
 PRIMARY KEY(tenant_id,owner_ref,operation_id),
 FOREIGN KEY(request_id,version) REFERENCES owner_setup_versions(request_id,version)
);
--> statement-breakpoint
CREATE UNIQUE INDEX owner_setup_operation_version ON owner_setup_operations(request_id,version);
--> statement-breakpoint
CREATE TRIGGER owner_setup_versions_sequence BEFORE INSERT ON owner_setup_versions BEGIN
 SELECT CASE WHEN NEW.version != COALESCE((SELECT MAX(version) FROM owner_setup_versions WHERE request_id=NEW.request_id),0)+1
 THEN RAISE(ABORT,'stale request version') END;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM owner_setup_requests r WHERE r.request_id=NEW.request_id
 AND json_extract(NEW.record,'$.request_id')=r.request_id AND json_extract(NEW.record,'$.tenant_id')=r.tenant_id
 AND json_extract(NEW.record,'$.owner_ref')=r.owner_ref AND json_extract(NEW.record,'$.created_at')=r.created_at
 AND json_extract(NEW.record,'$.version')=NEW.version AND json_extract(NEW.record,'$.expected_version')=NEW.version-1
 AND json_extract(NEW.record,'$.operation_id')=NEW.operation_id AND json_extract(NEW.record,'$.saved_at')=NEW.saved_at
 AND json_extract(NEW.record,'$.state')='UNCONFIRMED' AND NEW.saved_at>=r.created_at
 AND (NEW.version!=1 OR NEW.saved_at=r.created_at)) THEN RAISE(ABORT,'invalid request binding') END;
END;
--> statement-breakpoint
CREATE TRIGGER owner_setup_operations_binding BEFORE INSERT ON owner_setup_operations BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM owner_setup_requests r JOIN owner_setup_versions v ON r.request_id=v.request_id
 WHERE r.request_id=NEW.request_id AND r.tenant_id=NEW.tenant_id AND r.owner_ref=NEW.owner_ref
 AND v.version=NEW.version AND v.operation_id=NEW.operation_id
 AND json_extract(NEW.input_json,'$.operation_id')=NEW.operation_id
 AND json_extract(NEW.input_json,'$.expected_version')=NEW.version-1
 AND ((NEW.version=1 AND json_type(NEW.input_json,'$.request_id')='null') OR json_extract(NEW.input_json,'$.request_id')=NEW.request_id)
 AND json_extract(NEW.input_json,'$.draft')=json_extract(v.record,'$.draft')) THEN RAISE(ABORT,'invalid operation binding') END;
END;
--> statement-breakpoint
CREATE TRIGGER owner_setup_requests_no_update BEFORE UPDATE ON owner_setup_requests BEGIN SELECT RAISE(ABORT,'immutable request'); END;
--> statement-breakpoint
CREATE TRIGGER owner_setup_requests_no_delete BEFORE DELETE ON owner_setup_requests BEGIN SELECT RAISE(ABORT,'immutable request'); END;
--> statement-breakpoint
CREATE TRIGGER owner_setup_versions_no_update BEFORE UPDATE ON owner_setup_versions BEGIN SELECT RAISE(ABORT,'immutable request version'); END;
--> statement-breakpoint
CREATE TRIGGER owner_setup_versions_no_delete BEFORE DELETE ON owner_setup_versions BEGIN SELECT RAISE(ABORT,'immutable request version'); END;
--> statement-breakpoint
CREATE TRIGGER owner_setup_operations_no_update BEFORE UPDATE ON owner_setup_operations BEGIN SELECT RAISE(ABORT,'immutable request operation'); END;
--> statement-breakpoint
CREATE TRIGGER owner_setup_operations_no_delete BEFORE DELETE ON owner_setup_operations BEGIN SELECT RAISE(ABORT,'immutable request operation'); END;
