-- Prepared only. No production execution or delivery worker.
CREATE TABLE public.password_recovery_tokens (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 account_id uuid NOT NULL REFERENCES public.accounts(id),
 token_digest bytea NOT NULL UNIQUE CHECK(octet_length(token_digest)=32),
 auth_epoch bigint NOT NULL CHECK(auth_epoch>=0),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp() CHECK(isfinite(created_at)),
 expires_at timestamptz NOT NULL CHECK(isfinite(expires_at) AND expires_at>created_at),
 consumed_at timestamptz,
 revoked_at timestamptz,
 CHECK(consumed_at IS NULL OR (isfinite(consumed_at) AND consumed_at>=created_at AND consumed_at<expires_at)),
 CHECK(revoked_at IS NULL OR (isfinite(revoked_at) AND revoked_at>=created_at)),
 CHECK(consumed_at IS NULL OR revoked_at IS NULL)
);
CREATE INDEX password_recovery_pending_account_idx ON public.password_recovery_tokens(account_id)
 WHERE consumed_at IS NULL AND revoked_at IS NULL;
GRANT SELECT,INSERT,UPDATE ON public.password_recovery_tokens TO dental_lab_app;
