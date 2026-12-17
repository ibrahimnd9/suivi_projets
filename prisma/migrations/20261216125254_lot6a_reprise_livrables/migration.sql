-- Reprise des livrables antérieurs au circuit de validation (SF-07) :
-- un livrable « Livré » est en attente de validation depuis sa date de livraison,
-- un livrable « Validé » garde sa date de dernière mise à jour comme date de validation.
UPDATE "Deliverable"
SET "submittedAt" = COALESCE("actualDate"::timestamp, "updatedAt")
WHERE "status" IN ('LIVRE', 'VALIDE') AND "submittedAt" IS NULL;

UPDATE "Deliverable"
SET "validatedAt" = "updatedAt"
WHERE "status" = 'VALIDE' AND "validatedAt" IS NULL;
