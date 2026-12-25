-- Remove hardcoded dummy defaults on public.businesses so newly created stores
-- start blank and show only UI placeholders until the store admin configures them.

ALTER TABLE public.businesses
  ALTER COLUMN phone SET DEFAULT '',
  ALTER COLUMN address SET DEFAULT '',
  ALTER COLUMN logo_url SET DEFAULT '',
  ALTER COLUMN signature_url SET DEFAULT '',
  ALTER COLUMN geofence_lat DROP DEFAULT,
  ALTER COLUMN geofence_lng DROP DEFAULT,
  ALTER COLUMN geofence_enabled SET DEFAULT FALSE;
