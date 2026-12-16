-- Lot 6b (SF-13) : journal de traçabilité inaltérable, conservé 10 ans.
-- Aucune ligne ne peut être modifiée ; seule l'anonymisation du lien vers un compte supprimé
-- (userId mis à NULL par la clé étrangère) est admise. Une ligne ne peut être supprimée qu'une
-- fois sa durée de conservation échue (purge automatique de l'application).

CREATE OR REPLACE FUNCTION audit_log_protect() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."userId" IS NULL
       AND (to_jsonb(NEW) - 'userId') = (to_jsonb(OLD) - 'userId') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Journal de traçabilité : modification interdite (ligne %)', OLD.id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD."createdAt" < now() - interval '10 years' THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'Journal de traçabilité : suppression interdite avant 10 ans (ligne %)', OLD.id
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RAISE EXCEPTION 'Journal de traçabilité : opération % interdite', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "AuditLog_protect_row"
  BEFORE UPDATE OR DELETE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION audit_log_protect();

CREATE TRIGGER "AuditLog_protect_truncate"
  BEFORE TRUNCATE ON "AuditLog"
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_protect();
