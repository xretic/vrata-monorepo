-- Indexes for the filters of the audit log, which is never purged, for the purge of the outbox and for finding users by
-- the beginning of their address. Expand step. Built in place: there is no release yet, so no table is big.
CREATE INDEX "audit_events_action_idx" ON "vrata"."audit_events" USING btree ("realm_id","action","id");--> statement-breakpoint
CREATE INDEX "audit_events_actor_idx" ON "vrata"."audit_events" USING btree ("realm_id","actor_id","id");--> statement-breakpoint
CREATE INDEX "domain_events_dispatched_idx" ON "vrata"."domain_events" USING btree ("dispatched_at") WHERE dispatched_at is not null;--> statement-breakpoint
CREATE INDEX "users_email_prefix_idx" ON "vrata"."users" USING btree ("realm_id",lower(email::text) text_pattern_ops);