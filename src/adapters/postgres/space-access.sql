/* @name AccessOfSpace */
-- One statement, so that the three parts are read from the same state. The
-- database cannot tell that the email of a UNION is never null: each of the
-- three columns it comes from is NOT NULL, which the "!" states.
SELECT 'owner' AS kind, owner_email AS "email!", NULL AS prototype_id
FROM spaces WHERE slug = :space!
UNION ALL
SELECT 'viewer', email, NULL FROM space_viewers WHERE space_slug = :space!
UNION ALL
SELECT 'prototype-viewer', email, prototype_id
FROM prototype_viewers WHERE space_slug = :space!;

/* @name LockSpace */
-- Holds the space until the transaction ends, so that another update of the
-- same space waits here and then reads what this one stored.
SELECT FROM spaces WHERE slug = :space! FOR NO KEY UPDATE;

/* @name SetOwner */
UPDATE spaces SET owner_email = :owner! WHERE slug = :space!;

/* @name DeleteSpaceViewers */
DELETE FROM space_viewers WHERE space_slug = :space!;

/* @name InsertSpaceViewers */
INSERT INTO space_viewers (space_slug, email)
SELECT :space!, unnest(:emails!::text[]);

/* @name DeletePrototypeViewers */
DELETE FROM prototype_viewers WHERE space_slug = :space!;

/* @name InsertPrototypeViewers */
INSERT INTO prototype_viewers (space_slug, prototype_id, email)
SELECT :space!, * FROM unnest(:prototypeIds!::text[], :emails!::text[]);

/* @name RolesOf */
SELECT slug, owner_email FROM spaces
WHERE owner_email = :email! OR slug IN (
  SELECT space_slug FROM space_viewers WHERE email = :email!
);
