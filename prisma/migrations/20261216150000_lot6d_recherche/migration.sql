-- Lot 6d (SF-12) : recherche globale insensible aux accents (« reunion » trouve « Réunion »).
-- Extension fournie avec PostgreSQL (contrib) et « de confiance » : le propriétaire de la base peut l'installer.
CREATE EXTENSION IF NOT EXISTS unaccent;
