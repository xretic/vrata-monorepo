-- B1.8: signing key rotation (docs/security/cryptography.md#signing-key-lifecycle).
-- The signing_keys table is still empty (no release has shipped), so a plain index is fine.
--> statement-breakpoint
CREATE UNIQUE INDEX "signing_keys_one_next" ON "vrata"."signing_keys" USING btree ("realm_id","alg") WHERE state = 'next';--> statement-breakpoint
-- Grants (SEC-DATA-02). The idp generates keys (it alone holds private key material, encrypted
-- with the KEK before insert). The worker's rotation job changes states and removes retired
-- keys; it never reads private_jwk_enc.
GRANT INSERT ON "vrata"."signing_keys" TO vrata_idp;--> statement-breakpoint
GRANT SELECT ("kid", "realm_id", "alg", "state", "created_at", "activated_at", "retired_at"), UPDATE ("state", "activated_at", "retired_at"), DELETE ON "vrata"."signing_keys" TO vrata_worker;
