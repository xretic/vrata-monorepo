-- F1.2: admin-api saves the logo and the colour of the sign-in pages. Grant only: the column is there since
-- 0000. UPDATE on this table was taken away in 0007; settings, name and slug stay out of reach.
GRANT UPDATE ("branding", "updated_at") ON "vrata"."realms" TO vrata_admin;
