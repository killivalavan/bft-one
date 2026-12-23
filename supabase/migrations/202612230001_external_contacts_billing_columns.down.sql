ALTER TABLE public.external_contacts
  DROP COLUMN IF EXISTS gstin,
  DROP COLUMN IF EXISTS address;
