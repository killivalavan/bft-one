-- Restore legacy column defaults on public.businesses

ALTER TABLE public.businesses
  ALTER COLUMN phone SET DEFAULT '+91 98765 43210',
  ALTER COLUMN address SET DEFAULT '255, Rajiv Gandhi Salai (OMR), Navalur, Chennai, Tamil Nadu, India - 600130',
  ALTER COLUMN logo_url SET DEFAULT '/dummy-logo.svg',
  ALTER COLUMN signature_url SET DEFAULT '/default-signature.svg',
  ALTER COLUMN geofence_lat SET DEFAULT 12.8439000,
  ALTER COLUMN geofence_lng SET DEFAULT 80.2268000,
  ALTER COLUMN geofence_enabled SET DEFAULT TRUE;
