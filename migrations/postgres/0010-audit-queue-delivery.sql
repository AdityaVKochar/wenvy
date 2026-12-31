ALTER TABLE audit_events ADD COLUMN queue_delivery_id text UNIQUE;
ALTER TABLE audit_events ALTER COLUMN actor_service_account_id TYPE text;
