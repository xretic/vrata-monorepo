-- B1.4: hash chain for audit_events, computed by the database (SEC-DATA-05).
-- Expand step. ADD COLUMN ... NOT NULL without a default needs an empty table: 0000 and 0001 ship
-- in the same release, before any audit event exists.
ALTER TABLE "vrata"."audit_events" ADD COLUMN "chain_seq" bigint NOT NULL;--> statement-breakpoint
ALTER TABLE "vrata"."audit_events" ADD CONSTRAINT "audit_events_realm_chain_key" UNIQUE("realm_id","chain_seq");--> statement-breakpoint
-- Canonical bytes of an event: a JSON array (no key-order questions) of every column except the
-- hashes, with fixed text forms for timestamps and IPs. Version 1 of the format is the first
-- element; a future format change bumps it and the verifier accepts both.
CREATE FUNCTION "vrata"."audit_canonical"(e "vrata"."audit_events") RETURNS bytea
  LANGUAGE sql STABLE PARALLEL SAFE
  SET search_path = pg_catalog
AS $$
  SELECT convert_to(
    jsonb_build_array(
      1,
      e.id::text,
      e.realm_id::text,
      e.chain_seq::text,
      to_char(e.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      e.actor_type,
      e.actor_id,
      e.action,
      e.target_type,
      e.target_id,
      e.ip::text,
      e.user_agent,
      e.request_id,
      e.outcome,
      e.details
    )::text,
    'UTF8'
  )
$$;--> statement-breakpoint
-- Runs as vrata_owner (SECURITY DEFINER) so that roles with INSERT only can extend the chain
-- without reading the table. The advisory lock serialises writers per realm; the SELECT runs
-- after the lock with a fresh snapshot (READ COMMITTED), so it sees the previous writer's row.
-- Under a stricter isolation level the unique (realm_id, chain_seq) refuses a fork instead.
CREATE FUNCTION "vrata"."audit_events_chain"() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
DECLARE
  last_seq bigint;
  last_hash bytea;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('vrata.audit_events:' || NEW.realm_id::text, 0));
  SELECT chain_seq, hash INTO last_seq, last_hash
    FROM vrata.audit_events
   WHERE realm_id = NEW.realm_id
   ORDER BY chain_seq DESC
   LIMIT 1;
  IF last_seq IS NULL THEN
    NEW.chain_seq := 1;
    NEW.prev_hash := NULL;
  ELSE
    NEW.chain_seq := last_seq + 1;
    NEW.prev_hash := last_hash;
  END IF;
  NEW.hash := sha256(coalesce(NEW.prev_hash, ''::bytea) || vrata.audit_canonical(NEW));
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER "audit_events_chain" BEFORE INSERT ON "vrata"."audit_events"
  FOR EACH ROW EXECUTE FUNCTION "vrata"."audit_events_chain"();--> statement-breakpoint
-- Defence in depth on top of the grants: nobody, not even the owner, updates or truncates the
-- log through normal SQL. (Retention, if ever needed, gets its own reviewed migration.)
CREATE FUNCTION "vrata"."audit_events_append_only"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only' USING ERRCODE = 'insufficient_privilege';
END
$$;--> statement-breakpoint
CREATE TRIGGER "audit_events_no_update" BEFORE UPDATE ON "vrata"."audit_events"
  FOR EACH ROW EXECUTE FUNCTION "vrata"."audit_events_append_only"();--> statement-breakpoint
CREATE TRIGGER "audit_events_no_truncate" BEFORE TRUNCATE ON "vrata"."audit_events"
  FOR EACH STATEMENT EXECUTE FUNCTION "vrata"."audit_events_append_only"();--> statement-breakpoint
-- Functions are executable by PUBLIC by default; take that away. Triggers fire regardless.
REVOKE ALL ON FUNCTION "vrata"."audit_canonical"("vrata"."audit_events") FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION "vrata"."audit_events_chain"() FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION "vrata"."audit_events_append_only"() FROM PUBLIC;--> statement-breakpoint
-- The verifier (`vrata audit verify`, admin-api CLI) reads the chain as vrata_admin.
GRANT EXECUTE ON FUNCTION "vrata"."audit_canonical"("vrata"."audit_events") TO vrata_admin;
