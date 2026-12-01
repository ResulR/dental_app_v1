ALTER TABLE public.upload_sessions
  ADD COLUMN finalization_sha256 bytea,
  ADD COLUMN finalization_filename text,
  ADD COLUMN finalization_format text,
  ADD COLUMN finalization_object_key text COLLATE "C",
  ADD COLUMN finalization_storage_policy_version text,
  ADD CONSTRAINT upload_finalization_intent_complete CHECK (
    (finalization_sha256 IS NULL AND finalization_filename IS NULL AND finalization_format IS NULL AND finalization_object_key IS NULL AND finalization_storage_policy_version IS NULL)
    OR (octet_length(finalization_sha256)=32 AND btrim(finalization_filename)<>''
      AND length(finalization_filename)<=255 AND finalization_filename !~ '[\\/\r\n]' AND finalization_format IN ('stl','ply','obj','jpg','png','heic','pdf')
      AND finalization_object_key ~ '^[0-9a-f]{64}$'
      AND btrim(finalization_storage_policy_version)<>'')),
  ADD CONSTRAINT upload_finalization_intent_state CHECK (
    finalization_sha256 IS NULL OR state IN ('verifying','ready','rejected'));
CREATE UNIQUE INDEX upload_finalization_object_key_unique
  ON public.upload_sessions(finalization_object_key) WHERE finalization_object_key IS NOT NULL;
