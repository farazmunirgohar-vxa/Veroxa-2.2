\set ON_ERROR_STOP on
\set VERBOSITY verbose
DO $principal$
BEGIN
 IF session_user<>'ctrl004_test_actor' OR current_user<>session_user THEN RAISE EXCEPTION 'fixture needs real actor login'; END IF;
 IF build_action.decide('{}')->>'state'<>'denied' THEN RAISE EXCEPTION 'actor default deny'; END IF;
 BEGIN SET SESSION AUTHORIZATION ctrl004_test_issuer; RAISE EXCEPTION 'session principal forgery succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN SET ROLE veroxa_action_issuer; RAISE EXCEPTION 'issuer role escalation succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN SET ROLE veroxa_action_guardian; RAISE EXCEPTION 'guardian role escalation succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO build_action.principals VALUES('PRINCIPAL-FORGED-ACTOR',current_user::regrole,current_user,'issuer',true); RAISE EXCEPTION 'principal enrollment succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN UPDATE build_action.budgets SET limit_units=1000000; RAISE EXCEPTION 'budget forgery succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM count(*) FROM build_action.grants; RAISE EXCEPTION 'internal grant data exposed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM build_action.record_conditions('AUTH-UNKNOWN',1,1,'{"security":true,"quality":true,"truth":true,"evidence":true}',repeat('a',64)); RAISE EXCEPTION 'condition attestation exposed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $principal$;
SELECT 'ctrl004-principal-forgery-ok';
