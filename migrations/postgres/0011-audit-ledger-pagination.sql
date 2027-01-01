CREATE INDEX audit_events_organization_cursor_idx
  ON audit_events (organization_id, created_at DESC, id DESC);
