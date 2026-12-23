-- Add billing address and GSTIN columns to external_contacts for Invoice Generator client directory
ALTER TABLE public.external_contacts
  ADD COLUMN IF NOT EXISTS address TEXT,
  ADD COLUMN IF NOT EXISTS gstin TEXT;
