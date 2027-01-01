-- Allow a registry lookup to be stored as a warning when a 404 body cannot
-- be confirmed. Re-running this migration is safe.
alter table imprint_usage_events drop constraint if exists imprint_usage_events_status_check;
alter table imprint_usage_events add constraint imprint_usage_events_status_check
  check (status in ('running','succeeded','failed','held','warning'));
