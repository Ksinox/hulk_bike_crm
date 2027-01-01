CREATE TABLE IF NOT EXISTS msg_accounts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org text NOT NULL, provider text NOT NULL,
 slot text NOT NULL, remote text NOT NULL, name text NOT NULL, alias text NOT NULL DEFAULT '',
 capabilities jsonb NOT NULL, avatar text, enabled boolean NOT NULL DEFAULT true, error text, synced timestamptz,
 settings jsonb NOT NULL DEFAULT '{}', cursor_pos int NOT NULL DEFAULT 0,
 UNIQUE(org,provider,remote), UNIQUE(org,provider,slot)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS msg_threads (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), account uuid NOT NULL REFERENCES msg_accounts(id),
 remote text NOT NULL, person text, name text NOT NULL, avatar text, item jsonb NOT NULL DEFAULT '{}',
 updated bigint NOT NULL, preview text NOT NULL DEFAULT '', waiting boolean NOT NULL DEFAULT false,
 assignee int, starred boolean NOT NULL DEFAULT false, archived boolean NOT NULL DEFAULT false,
 tags text NOT NULL DEFAULT '', stage text NOT NULL DEFAULT 'Новое', client_id int, deal_id int, rental_id int,
 loaded int NOT NULL DEFAULT 0, complete boolean NOT NULL DEFAULT false, refreshed timestamptz,
 UNIQUE(account,remote)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS msg_inbox ON msg_threads(account,updated DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS msg_person ON msg_threads(person,account);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS msg_messages (
 id serial PRIMARY KEY, thread uuid NOT NULL REFERENCES msg_threads(id), remote text,
 nonce uuid, author int, kind text NOT NULL CHECK(kind IN ('in','out','note')),
 body text NOT NULL, picture text, stamp bigint NOT NULL, state text NOT NULL,
 unread boolean NOT NULL DEFAULT false, failure text, attachment text, attempts int NOT NULL DEFAULT 0, claimed timestamptz,
 UNIQUE(thread,remote), UNIQUE(thread,nonce)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS msg_history ON msg_messages(thread,stamp DESC,id DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS msg_unread ON msg_messages(thread) WHERE unread;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS msg_queue ON msg_messages(id) WHERE state IN ('queued','sending');
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS msg_audit (
 id bigserial PRIMARY KEY, account uuid NOT NULL REFERENCES msg_accounts(id), thread uuid REFERENCES msg_threads(id),
 actor int, action text NOT NULL, at timestamptz NOT NULL DEFAULT now()
);
