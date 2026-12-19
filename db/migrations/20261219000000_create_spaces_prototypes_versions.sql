-- migrate:up

-- The domain decides what a valid value is. A CHECK below repeats a rule only
-- where SQL states it exactly as the domain does.

CREATE TABLE spaces (
  slug text PRIMARY KEY CHECK (slug ~ '^[a-z0-9]{12}$'),
  name text NOT NULL CHECK (name <> ''),
  -- A space has exactly one owner, so the owner is a column, not a row.
  owner_email text NOT NULL CHECK (owner_email <> ''),
  created_at timestamptz NOT NULL
);

CREATE INDEX spaces_owner_email ON spaces (owner_email);

CREATE TABLE space_viewers (
  space_slug text NOT NULL REFERENCES spaces (slug),
  email text NOT NULL CHECK (email <> ''),
  PRIMARY KEY (space_slug, email)
);

CREATE INDEX space_viewers_email ON space_viewers (email);

CREATE TABLE prototypes (
  id text PRIMARY KEY CHECK (id ~ '^[a-z0-9]{12}$'),
  space_slug text NOT NULL REFERENCES spaces (slug),
  label text NOT NULL CHECK (label <> ''),
  created_at timestamptz NOT NULL,
  -- Lets prototype_viewers reference a prototype together with its space.
  UNIQUE (id, space_slug)
);

CREATE INDEX prototypes_space_slug ON prototypes (space_slug);

CREATE TABLE prototype_viewers (
  space_slug text NOT NULL,
  prototype_id text NOT NULL,
  email text NOT NULL CHECK (email <> ''),
  PRIMARY KEY (prototype_id, email),
  -- A space shares only its own prototypes.
  FOREIGN KEY (prototype_id, space_slug) REFERENCES prototypes (id, space_slug)
);

CREATE INDEX prototype_viewers_space_slug ON prototype_viewers (space_slug);

CREATE TABLE prototype_versions (
  prototype_id text NOT NULL REFERENCES prototypes (id),
  number integer NOT NULL CHECK (number >= 1),
  created_at timestamptz NOT NULL,
  -- Two publications of one prototype never store the same number.
  PRIMARY KEY (prototype_id, number)
);

CREATE TABLE version_files (
  prototype_id text NOT NULL,
  number integer NOT NULL,
  path text NOT NULL CHECK (path <> ''),
  hash text NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
  size bigint NOT NULL CHECK (size >= 0),
  PRIMARY KEY (prototype_id, number, path),
  FOREIGN KEY (prototype_id, number)
    REFERENCES prototype_versions (prototype_id, number)
);

-- migrate:down

DROP TABLE version_files;
DROP TABLE prototype_versions;
DROP TABLE prototype_viewers;
DROP TABLE prototypes;
DROP TABLE space_viewers;
DROP TABLE spaces;
