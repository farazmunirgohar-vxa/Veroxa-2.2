\set ON_ERROR_STOP on
-- Deterministic fractional second proof: PostgreSQL's direct numeric->bigint
-- cast rounds; explicit floor matches the accepted Node evaluator's clock.
do $g2_003_temporal$
declare v_sample timestamptz;
        v_fraction numeric;
        v_floor bigint;
        v_cast bigint;
        v_function text;
begin
  v_sample := to_timestamp(2000000000) + interval '0.75 seconds';
  v_fraction := extract(epoch from v_sample);
  v_floor := floor(v_fraction)::bigint;
  v_cast := v_fraction::bigint;
  if v_fraction <> 2000000000.750000
     or v_floor <> 2000000000
     or v_cast <> 2000000001 then
    raise exception 'g2_003_fractional_epoch_semantics';
  end if;
  select pg_get_functiondef('veroxa_truth.confirm_owner(text,text,text,bigint,bigint,bigint,text,text,text,text,text,text,bigint,bigint)'::regprocedure)
    into v_function;
  if position('floor(extract(epoch from statement_timestamp()))::bigint' in v_function) = 0
     or position('v_now := extract(epoch from statement_timestamp())::bigint' in v_function) > 0 then
    raise exception 'g2_003_confirm_clock_not_floor';
  end if;
end $g2_003_temporal$;
