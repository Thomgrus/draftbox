-- Run once, on a new volume. The application owns its database and nothing
-- else of the server: it can neither run programs there nor read its files.
-- The administrator is left with no password, and so gets in from inside
-- the container alone.
\getenv password POSTGRES_PASSWORD
CREATE ROLE draftbox LOGIN PASSWORD :'password';
CREATE DATABASE draftbox OWNER draftbox;
ALTER ROLE postgres PASSWORD NULL;
