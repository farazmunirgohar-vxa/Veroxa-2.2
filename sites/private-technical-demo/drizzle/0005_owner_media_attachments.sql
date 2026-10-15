-- Additive synthetic source only; no hosted migration is authorized.
CREATE TABLE owner_media_attachments (
 receipt_id TEXT PRIMARY KEY NOT NULL,
 tenant_id TEXT NOT NULL CHECK(tenant_id LIKE 'synthetic.%'),
 owner_ref TEXT NOT NULL CHECK(length(owner_ref)=64),
 operation_id TEXT NOT NULL,
 request_id TEXT NOT NULL,
 request_version INTEGER NOT NULL CHECK(request_version>0),
 association TEXT NOT NULL CHECK(json_valid(association)),
 record TEXT NOT NULL CHECK(json_valid(record)),
 UNIQUE(tenant_id,owner_ref,operation_id),
 UNIQUE(tenant_id,owner_ref,association),
 FOREIGN KEY(request_id,request_version) REFERENCES owner_setup_versions(request_id,version)
);
--> statement-breakpoint
CREATE TRIGGER owner_media_attachment_binding BEFORE INSERT ON owner_media_attachments BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM owner_setup_requests r WHERE r.request_id=NEW.request_id
 AND r.owner_ref=NEW.owner_ref AND r.tenant_id=NEW.tenant_id)
 OR json_extract(NEW.record,'$.receipt_id') IS NOT NEW.receipt_id
 OR json_extract(NEW.record,'$.owner_ref') IS NOT NEW.owner_ref
 OR json_extract(NEW.record,'$.tenant_id') IS NOT NEW.tenant_id
 OR json_extract(NEW.record,'$.command.operation_id') IS NOT NEW.operation_id
 OR json_extract(NEW.record,'$.command.request_id') IS NOT NEW.request_id
 OR json_extract(NEW.record,'$.command.request_version') IS NOT NEW.request_version
 THEN RAISE(ABORT,'invalid attachment binding') END;
END;
--> statement-breakpoint
CREATE TRIGGER owner_media_attachment_no_update BEFORE UPDATE ON owner_media_attachments BEGIN SELECT RAISE(ABORT,'immutable attachment'); END;
--> statement-breakpoint
CREATE TRIGGER owner_media_attachment_no_delete BEFORE DELETE ON owner_media_attachments BEGIN SELECT RAISE(ABORT,'immutable attachment'); END;
