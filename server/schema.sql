CREATE TABLE IF NOT EXISTS accounts (
    id text PRIMARY KEY, login text UNIQUE NOT NULL, name text NOT NULL,
    password text NOT NULL, role text NOT NULL CHECK (role IN ('admin','member','guest')),
    scope text, active boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS sessions (
    digest text PRIMARY KEY, account text NOT NULL REFERENCES accounts(id),
    expires timestamptz NOT NULL, readonly boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS invites (
    digest text PRIMARY KEY, role text NOT NULL, scope text, expires timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS objects (
    id text PRIMARY KEY, project text NOT NULL, parent text NOT NULL, kind text NOT NULL,
    pos bigint NOT NULL, body jsonb NOT NULL, rev bigint NOT NULL, actor text NOT NULL REFERENCES accounts(id)
);
CREATE INDEX IF NOT EXISTS objects_project ON objects(project);
CREATE INDEX IF NOT EXISTS objects_parent ON objects(parent);
CREATE TABLE IF NOT EXISTS login_attempts(
    account_hash text PRIMARY KEY, expires timestamptz NOT NULL, attempts integer NOT NULL
);
CREATE TABLE IF NOT EXISTS clock (id integer PRIMARY KEY CHECK(id=1), tick bigint NOT NULL);
INSERT INTO clock VALUES(1,1) ON CONFLICT DO NOTHING;
-- Existing rows belong to the original team. Preserve its revision for offline clients.
CREATE TABLE IF NOT EXISTS teams (
    id text PRIMARY KEY, name text NOT NULL, active boolean NOT NULL DEFAULT true,
    tick bigint NOT NULL DEFAULT 1, created timestamptz NOT NULL DEFAULT now()
);
INSERT INTO teams(id,name,tick) SELECT 'default','Mein Team',tick FROM clock WHERE id=1 ON CONFLICT DO NOTHING;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS team_id text NOT NULL DEFAULT 'default' REFERENCES teams(id);
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS photo text;
CREATE TABLE IF NOT EXISTS canva_accounts (
    account text PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    canva_team text NOT NULL, credentials bytea NOT NULL
);
CREATE TABLE IF NOT EXISTS canva_settings (
    team text PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
    folder text NOT NULL DEFAULT '', enabled boolean NOT NULL DEFAULT false
);
ALTER TABLE objects ADD COLUMN IF NOT EXISTS team_id text NOT NULL DEFAULT 'default' REFERENCES teams(id);
ALTER TABLE invites ADD COLUMN IF NOT EXISTS team_id text NOT NULL DEFAULT 'default' REFERENCES teams(id);
CREATE INDEX IF NOT EXISTS objects_team ON objects(team_id);
CREATE INDEX IF NOT EXISTS accounts_team ON accounts(team_id);
CREATE INDEX IF NOT EXISTS invites_team ON invites(team_id);

-- Operators are deliberately outside the team account and session tables.
CREATE TABLE IF NOT EXISTS operator_account (
    id integer PRIMARY KEY CHECK(id=1), login text NOT NULL, password text NOT NULL
);
CREATE TABLE IF NOT EXISTS operator_sessions (
    digest text PRIMARY KEY, expires timestamptz NOT NULL
);

-- Private account data never enters the board snapshot.
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS recovery_email text;
ALTER TABLE operator_account ADD COLUMN IF NOT EXISTS recovery_email text;
CREATE TABLE IF NOT EXISTS mail_tokens (
    owner text NOT NULL, purpose text NOT NULL CHECK (purpose IN ('verify','reset')),
    digest text UNIQUE NOT NULL, email text NOT NULL, expires timestamptz NOT NULL,
    PRIMARY KEY (owner,purpose)
);

-- Pairing secrets are short-lived and stored only as digests.
CREATE TABLE IF NOT EXISTS impact_codes (
  account text PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  digest text UNIQUE NOT NULL, expires timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS impact_accounts (
  account text PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  tenant text NOT NULL, person text NOT NULL, UNIQUE(tenant,person)
);
CREATE TABLE IF NOT EXISTS impact_boards (
  board text PRIMARY KEY REFERENCES objects(id) ON DELETE CASCADE,
  team text NOT NULL REFERENCES teams(id),
  tenant text NOT NULL, item text NOT NULL, details jsonb NOT NULL,
  UNIQUE(team,tenant,item)
);

CREATE TABLE IF NOT EXISTS team_provider_keys (
    team text NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    service text NOT NULL CHECK (service IN ('openai','pexafy')),
    credentials bytea NOT NULL,
    PRIMARY KEY (team,service)
);
