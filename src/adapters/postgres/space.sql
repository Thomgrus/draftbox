/* @name InsertSpace */
INSERT INTO spaces (slug, name, owner_email, created_at)
VALUES (:slug!, :name!, :owner!, :createdAt!)
ON CONFLICT (slug) DO NOTHING
RETURNING slug;

/* @name FindSpacesBySlugs */
SELECT slug, name, created_at FROM spaces
WHERE slug = ANY (:slugs!::text[]);
