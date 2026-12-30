-- Lot P2 : reprise des données avant suppression des anciennes colonnes.

-- 1. Natures de budget PTBA (liste administrable), reprises des quatre natures fixes.
INSERT INTO "RefItem" ("id", "kind", "code", "label", "sortOrder", "active", "isDefault", "createdAt", "updatedAt") VALUES
  ('ptba-nature-rh', 'PTBA_BUDGET_NATURE', 'RH', 'Ressources humaines', 10, true, false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ptba-nature-prestations', 'PTBA_BUDGET_NATURE', 'PRESTATIONS', 'Prestations', 20, true, false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ptba-nature-investissements', 'PTBA_BUDGET_NATURE', 'INVESTISSEMENTS', 'Investissements', 30, true, false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('ptba-nature-fonctionnement', 'PTBA_BUDGET_NATURE', 'FONCTIONNEMENT', 'Fonctionnement', 40, true, false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("kind", "code") DO NOTHING;

-- 2. Montants prévus : une ligne par nature non nulle.
INSERT INTO "PtbaBudgetLine" ("id", "activityId", "natureId", "planned", "source", "updatedAt")
SELECT 'pbl-' || a."id" || '-' || n.code, a."id", r."id", n.amount, 'Reprise du budget saisi avant le lot P2', CURRENT_TIMESTAMP
FROM "PtbaActivity" a
CROSS JOIN LATERAL (VALUES
  ('RH', a."budgetHr"), ('PRESTATIONS', a."budgetServices"),
  ('INVESTISSEMENTS', a."budgetInvestment"), ('FONCTIONNEMENT', a."budgetOperating")
) AS n(code, amount)
JOIN "RefItem" r ON r."kind" = 'PTBA_BUDGET_NATURE' AND r."code" = n.code
WHERE n.amount <> 0;

-- 3. Rôles : le responsable devient responsable principal, les participants des participants.
INSERT INTO "PtbaActivityRole" ("id", "activityId", "userId", "role", "startDate", "createdAt")
SELECT 'par-' || a."id", a."id", a."ownerId", 'PRINCIPAL', a."createdAt"::date, CURRENT_TIMESTAMP
FROM "PtbaActivity" a WHERE a."ownerId" IS NOT NULL;

INSERT INTO "PtbaActivityRole" ("id", "activityId", "userId", "role", "startDate", "createdAt")
SELECT 'par-' || p."id", p."activityId", p."userId", 'PARTICIPANT', a."createdAt"::date, CURRENT_TIMESTAMP
FROM "PtbaParticipant" p JOIN "PtbaActivity" a ON a."id" = p."activityId";

-- 4. Suppression des anciennes structures.
ALTER TABLE "PtbaParticipant" DROP CONSTRAINT "PtbaParticipant_activityId_fkey";
ALTER TABLE "PtbaParticipant" DROP CONSTRAINT "PtbaParticipant_userId_fkey";

ALTER TABLE "PtbaActivity" DROP COLUMN "budgetHr",
DROP COLUMN "budgetInvestment",
DROP COLUMN "budgetOperating",
DROP COLUMN "budgetServices";

DROP TABLE "PtbaParticipant";
