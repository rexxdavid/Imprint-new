-- Old JSON-hashed work remains historical; current answers are reconciled using the new portable key.
update discovery_analysis_work set state='cancelled',lease_until=null where state in ('pending','running','unavailable');
