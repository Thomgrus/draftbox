/* @name LatestVersion */
-- One statement, so that a version is read with all of its files. Every
-- version has at least its entry page, so the join loses none.
SELECT version.number, version.created_at, file.path, file.hash, file.size
FROM prototype_versions AS version
JOIN version_files AS file USING (prototype_id, number)
WHERE version.prototype_id = :prototypeId! AND version.number = (
  SELECT max(number) FROM prototype_versions WHERE prototype_id = :prototypeId!
);

/* @name LockPrototype */
-- Holds the prototype until the transaction ends, so that another publication
-- waits here and then reads the version this one stored: next is asked once,
-- with the latest that stays the latest.
SELECT FROM prototypes WHERE id = :prototypeId! FOR NO KEY UPDATE;

/* @name InsertVersion */
INSERT INTO prototype_versions (prototype_id, number, created_at)
VALUES (:prototypeId!, :number!, :createdAt!);

/* @name InsertVersionFiles */
INSERT INTO version_files (prototype_id, number, path, hash, size)
SELECT :prototypeId!, :number!, *
FROM unnest(:paths!::text[], :hashes!::text[], :sizes!::bigint[]);
