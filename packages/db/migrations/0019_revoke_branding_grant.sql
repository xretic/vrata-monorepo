-- Takes back what 0016 gave: organizations have no branding any more (ADR-0023), so nothing writes these columns
-- (SEC-DATA-02). Contract step for a privilege only: no table or column changes, and no released code uses it.
REVOKE UPDATE ("branding", "updated_at") ON "vrata"."realms" FROM vrata_admin;
