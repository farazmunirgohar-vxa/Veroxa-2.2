\set ON_ERROR_STOP on
\ir ctrl003_catalog_fingerprint.sql
BEGIN;
ALTER TABLE build_control.coordinator_leases ENABLE ROW LEVEL SECURITY;
\ir ctrl003_catalog_fingerprint.sql
ROLLBACK;
\ir ctrl003_catalog_fingerprint.sql
BEGIN;
ALTER TABLE build_control.coordinator_leases FORCE ROW LEVEL SECURITY;
\ir ctrl003_catalog_fingerprint.sql
ROLLBACK;
\ir ctrl003_catalog_fingerprint.sql
BEGIN;
CREATE POLICY completion_probe ON build_control.coordinator_leases FOR SELECT TO veroxa_build_owner USING (true);
\ir ctrl003_catalog_fingerprint.sql
ROLLBACK;
\ir ctrl003_catalog_fingerprint.sql
BEGIN;
CREATE POLICY completion_probe ON build_control.coordinator_leases AS RESTRICTIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false);
\ir ctrl003_catalog_fingerprint.sql
ROLLBACK;
\ir ctrl003_catalog_fingerprint.sql
SELECT 'ctrl003-completion-catalog-tamper-ok' AS result;
