-- Prepared only. No route, challenge delivery or production migration.
CREATE TABLE public.clinic_email_changes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 clinic_id uuid NOT NULL REFERENCES public.clinics(id),
 account_id uuid NOT NULL REFERENCES public.accounts(id),
 requested_by uuid NOT NULL REFERENCES public.accounts(id),
 decided_by uuid REFERENCES public.accounts(id),
 old_email text NOT NULL CHECK(btrim(old_email)<>''),
 old_email_key text COLLATE "C" NOT NULL CHECK(btrim(old_email_key)<>''),
 proposed_email text NOT NULL CHECK(btrim(proposed_email)<>''),
 proposed_email_key text COLLATE "C" NOT NULL CHECK(btrim(proposed_email_key)<>''),
 decision text NOT NULL DEFAULT 'pending' CHECK(decision IN ('pending','approved','refused')),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 token_digest bytea UNIQUE CHECK(token_digest IS NULL OR octet_length(token_digest)=32),
 expires_at timestamptz CHECK(expires_at IS NULL OR isfinite(expires_at)),
 consumed_at timestamptz CHECK(consumed_at IS NULL OR isfinite(consumed_at)),
 revoked_at timestamptz CHECK(revoked_at IS NULL OR isfinite(revoked_at)),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK(isfinite(created_at)),
 decided_at timestamptz CHECK(decided_at IS NULL OR isfinite(decided_at)),
 CONSTRAINT email_change_challenge_after_approval CHECK(
   (decision='approved' AND token_digest IS NOT NULL AND expires_at IS NOT NULL AND decided_by IS NOT NULL AND decided_at IS NOT NULL)
   OR (decision<>'approved' AND token_digest IS NULL AND expires_at IS NULL AND consumed_at IS NULL)),
 CONSTRAINT email_change_no_dual_terminal CHECK(consumed_at IS NULL OR revoked_at IS NULL)
);
CREATE UNIQUE INDEX clinic_email_one_open ON public.clinic_email_changes(clinic_id)
 WHERE decision IN ('pending','approved') AND consumed_at IS NULL AND revoked_at IS NULL;
CREATE INDEX clinic_email_account_history ON public.clinic_email_changes(account_id,created_at DESC,id DESC);
GRANT SELECT,INSERT,UPDATE ON public.clinic_email_changes TO dental_lab_app;
