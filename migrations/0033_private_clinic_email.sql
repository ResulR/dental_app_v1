-- Prepared only. No delivery worker or production execution.
CREATE TABLE public.private_clinic_email_challenges (
 change_id uuid PRIMARY KEY REFERENCES public.clinic_email_changes(id),
 account_id uuid NOT NULL REFERENCES public.accounts(id),
 expires_at_ms bigint NOT NULL CHECK(expires_at_ms>0 AND expires_at_ms<=8640000000000000),
 version integer NOT NULL CHECK(version=1),
 key_id text NOT NULL CHECK(key_id ~ '^[A-Za-z0-9_-]{1,64}$'),
 nonce bytea NOT NULL CHECK(octet_length(nonce)=12),
 tag bytea NOT NULL CHECK(octet_length(tag)=16),
 ciphertext bytea NOT NULL CHECK(octet_length(ciphertext)>0 AND octet_length(ciphertext)<=4096)
);
CREATE TABLE public.private_clinic_email_notices (
 change_id uuid PRIMARY KEY REFERENCES public.clinic_email_changes(id),
 account_id uuid NOT NULL REFERENCES public.accounts(id),
 auth_epoch bigint NOT NULL CHECK(auth_epoch>=0),
 version integer NOT NULL CHECK(version=1),
 key_id text NOT NULL CHECK(key_id ~ '^[A-Za-z0-9_-]{1,64}$'),
 nonce bytea NOT NULL CHECK(octet_length(nonce)=12),
 tag bytea NOT NULL CHECK(octet_length(tag)=16),
 ciphertext bytea NOT NULL CHECK(octet_length(ciphertext)>0 AND octet_length(ciphertext)<=4096)
);
GRANT INSERT ON public.private_clinic_email_challenges TO dental_lab_app;
GRANT INSERT ON public.private_clinic_email_notices TO dental_lab_app;
