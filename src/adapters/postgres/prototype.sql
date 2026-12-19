/* @name InsertPrototype */
INSERT INTO prototypes (id, space_slug, label, created_at)
VALUES (:id!, :spaceSlug!, :label!, :createdAt!)
ON CONFLICT (id) DO NOTHING
RETURNING id;

/* @name FindPrototypeById */
SELECT id, space_slug, label, created_at FROM prototypes WHERE id = :id!;

/* @name FindPrototypesBySpace */
SELECT id, space_slug, label, created_at
FROM prototypes WHERE space_slug = :space!;
