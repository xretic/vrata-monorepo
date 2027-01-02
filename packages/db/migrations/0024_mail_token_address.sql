-- Second security review of 0020 to 0023 (SEC-AUTH-06). Expand step: a column without a default. Links that are on their
-- way have no address and work as before; they are good for 24 hours at most.
ALTER TABLE "vrata"."email_tokens" ADD COLUMN "address_hash" "bytea";--> statement-breakpoint
ALTER TABLE "vrata"."email_tokens" ADD CONSTRAINT "email_tokens_address_length" CHECK (octet_length(address_hash) = 32);--> statement-breakpoint
-- A person who proves their address by a link from a mail is no longer vouched for by an administrator only.
GRANT UPDATE ("email_vouched") ON "vrata"."users" TO vrata_idp;
