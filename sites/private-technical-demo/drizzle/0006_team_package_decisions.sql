-- Additive SOURCE ONLY. No hosted migration or application activation.
CREATE TABLE team_package_decisions (
 decision_id TEXT PRIMARY KEY NOT NULL,
 tenant_id TEXT NOT NULL CHECK(tenant_id LIKE 'synthetic.%'),
 owner_ref TEXT NOT NULL CHECK(length(owner_ref)=64),
 team_ref TEXT NOT NULL CHECK(length(team_ref)=64 AND team_ref!=owner_ref),
 target_sha256 TEXT NOT NULL CHECK(length(target_sha256)=64),
 request_id TEXT NOT NULL,
 request_version INTEGER NOT NULL CHECK(request_version>0),
 receipt_id TEXT NOT NULL REFERENCES owner_media_attachments(receipt_id),
 version INTEGER NOT NULL CHECK(version BETWEEN 1 AND 64),
 operation_id TEXT NOT NULL,
 command_json TEXT NOT NULL CHECK(json_valid(command_json) AND length(CAST(command_json AS BLOB))<=8192),
 record TEXT NOT NULL CHECK(json_valid(record) AND length(CAST(record AS BLOB))<=12288),
 saved_at INTEGER NOT NULL CHECK(saved_at>0),
 previous_decision_id TEXT REFERENCES team_package_decisions(decision_id),
 UNIQUE(tenant_id,owner_ref,team_ref,operation_id),
 UNIQUE(tenant_id,owner_ref,target_sha256,version),
 FOREIGN KEY(request_id,request_version) REFERENCES owner_setup_versions(request_id,version)
);
--> statement-breakpoint
CREATE TRIGGER team_decision_binding BEFORE INSERT ON team_package_decisions BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM owner_setup_requests r JOIN owner_media_attachments a ON a.request_id=r.request_id
 WHERE r.request_id=NEW.request_id AND r.tenant_id=NEW.tenant_id AND r.owner_ref=NEW.owner_ref
 AND a.receipt_id=NEW.receipt_id AND a.tenant_id=NEW.tenant_id AND a.owner_ref=NEW.owner_ref AND a.request_version=NEW.request_version)
 OR NEW.request_version IS NOT (SELECT MAX(version) FROM owner_setup_versions WHERE request_id=NEW.request_id)
 OR NEW.version IS NOT COALESCE((SELECT MAX(version) FROM team_package_decisions WHERE tenant_id=NEW.tenant_id AND owner_ref=NEW.owner_ref AND target_sha256=NEW.target_sha256),0)+1
 OR NEW.previous_decision_id IS NOT (SELECT decision_id FROM team_package_decisions WHERE tenant_id=NEW.tenant_id AND owner_ref=NEW.owner_ref AND target_sha256=NEW.target_sha256 ORDER BY version DESC LIMIT 1)
 OR NEW.saved_at<COALESCE((SELECT saved_at FROM team_package_decisions WHERE tenant_id=NEW.tenant_id AND owner_ref=NEW.owner_ref AND target_sha256=NEW.target_sha256 ORDER BY version DESC LIMIT 1),0)
 THEN RAISE(ABORT,'stale technical review target or sequence') END;
 SELECT CASE WHEN json_extract(NEW.record,'$.schema_version') IS NOT 'veroxa.synthetic-team-technical-review/v1'
 OR json_extract(NEW.record,'$.decision_id') IS NOT NEW.decision_id
 OR json_extract(NEW.record,'$.tenant_id') IS NOT NEW.tenant_id
 OR json_extract(NEW.record,'$.owner_ref') IS NOT NEW.owner_ref
 OR json_extract(NEW.record,'$.team_ref') IS NOT NEW.team_ref
 OR json_extract(NEW.record,'$.target_sha256') IS NOT NEW.target_sha256
 OR json_extract(NEW.record,'$.version') IS NOT NEW.version
 OR json_extract(NEW.record,'$.previous_decision_id') IS NOT NEW.previous_decision_id
 OR json_extract(NEW.record,'$.saved_at') IS NOT NEW.saved_at
 OR json_extract(NEW.record,'$.command') IS NOT json(NEW.command_json)
 OR json_extract(NEW.command_json,'$.operation_id') IS NOT NEW.operation_id
 OR json_extract(NEW.command_json,'$.expected_version') IS NOT NEW.version-1
 OR json_extract(NEW.command_json,'$.target.request_id') IS NOT NEW.request_id
 OR json_extract(NEW.command_json,'$.target.request_version') IS NOT NEW.request_version
 OR json_extract(NEW.command_json,'$.target.receipt_id') IS NOT NEW.receipt_id
 OR json_extract(NEW.command_json,'$.review_kind') IS NOT 'CANONICAL_EVIDENCE_LINKS'
 OR json_extract(NEW.command_json,'$.action') IS NULL
 OR json_extract(NEW.command_json,'$.action') NOT IN ('TECHNICAL_REVIEW_ACCEPT','TECHNICAL_REVIEW_REJECT')
 OR json_type(NEW.command_json,'$.reason') IS NOT 'text'
 OR length(json_extract(NEW.command_json,'$.reason')) NOT BETWEEN 1 AND 2000
 OR length(CAST(json_extract(NEW.command_json,'$.reason') AS BLOB))>4000
 OR trim(json_extract(NEW.command_json,'$.reason')) IS NOT json_extract(NEW.command_json,'$.reason')
 OR json_extract(NEW.record,'$.business_truth') IS NOT 'UNCONFIRMED'
 OR json_extract(NEW.record,'$.content_review') IS NOT 'NOT_PERFORMED'
 OR json_extract(NEW.record,'$.ready') IS NOT 'NOT_CREATED'
 OR json_extract(NEW.record,'$.publication_approval') IS NOT 'NOT_GRANTED'
 THEN RAISE(ABORT,'invalid technical review record') END;
END;
--> statement-breakpoint
CREATE TRIGGER team_decision_history_size AFTER INSERT ON team_package_decisions BEGIN
 SELECT CASE WHEN length(CAST((SELECT json_group_array(json_object('decision_id',decision_id,'tenant_id',tenant_id,'owner_ref',owner_ref,'team_ref',team_ref,'target_sha256',target_sha256,'request_id',request_id,'request_version',request_version,'receipt_id',receipt_id,'version',version,'operation_id',operation_id,'command_json',command_json,'record',record,'saved_at',saved_at,'previous_decision_id',previous_decision_id)) FROM
 (SELECT * FROM team_package_decisions WHERE tenant_id=NEW.tenant_id AND owner_ref=NEW.owner_ref AND target_sha256=NEW.target_sha256 ORDER BY version)) AS BLOB))>524288
 THEN RAISE(ABORT,'technical review history size limit') END;
END;
--> statement-breakpoint
CREATE TRIGGER team_decision_no_update BEFORE UPDATE ON team_package_decisions BEGIN SELECT RAISE(ABORT,'immutable technical review'); END;
--> statement-breakpoint
CREATE TRIGGER team_decision_no_delete BEFORE DELETE ON team_package_decisions BEGIN SELECT RAISE(ABORT,'immutable technical review'); END;
