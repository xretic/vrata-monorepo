-- Contract step of 0010: the clear payload is gone. (Two files because the previous app version still
-- writes the column; with nothing deployed they ship together.)
ALTER TABLE "vrata"."oidc_payloads" DROP COLUMN "payload";
