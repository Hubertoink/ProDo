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
