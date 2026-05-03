CREATE UNIQUE INDEX IF NOT EXISTS "publications_variant_connected_account_scheduled_for_unique"
ON "publications" ("variant_id", "connected_account_id", "scheduled_for")
WHERE "status" IN ('scheduled', 'publishing', 'reconnect_needed', 'failed');
