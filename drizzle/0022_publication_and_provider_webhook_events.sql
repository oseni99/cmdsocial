DO $$
BEGIN
  CREATE TYPE publication_event_actor_type AS ENUM ('user', 'worker', 'system');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END
$$;

DO $$
BEGIN
  CREATE TYPE provider_webhook_status AS ENUM ('received', 'handled', 'ignored', 'failed');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END
$$;

CREATE TABLE IF NOT EXISTS publication_events (
  id serial PRIMARY KEY NOT NULL,
  publication_id integer NOT NULL REFERENCES publications(id) ON DELETE cascade,
  from_status publication_status,
  to_status publication_status NOT NULL,
  reason_code varchar(100) NOT NULL,
  reason_message text,
  actor_type publication_event_actor_type DEFAULT 'system' NOT NULL,
  actor_id varchar(120),
  metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS publication_events_publication_idx ON publication_events (publication_id);
CREATE INDEX IF NOT EXISTS publication_events_created_at_idx ON publication_events (created_at);

CREATE TABLE IF NOT EXISTS provider_webhook_events (
  id serial PRIMARY KEY NOT NULL,
  provider provider NOT NULL,
  provider_object varchar(100),
  delivery_key varchar(255),
  request_signature varchar(255),
  status provider_webhook_status DEFAULT 'received' NOT NULL,
  matched_count integer DEFAULT 0 NOT NULL,
  updated_count integer DEFAULT 0 NOT NULL,
  confirmed_count integer DEFAULT 0 NOT NULL,
  error_code varchar(100),
  error_message text,
  payload jsonb DEFAULT '{}'::jsonb NOT NULL,
  metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
  received_at timestamp with time zone DEFAULT now() NOT NULL,
  processed_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS provider_webhook_events_provider_idx ON provider_webhook_events (provider);
CREATE INDEX IF NOT EXISTS provider_webhook_events_status_idx ON provider_webhook_events (status);
CREATE INDEX IF NOT EXISTS provider_webhook_events_delivery_key_idx ON provider_webhook_events (delivery_key);
CREATE INDEX IF NOT EXISTS provider_webhook_events_received_at_idx ON provider_webhook_events (received_at);
