-- CreateEnum
CREATE TYPE "PtbaRole" AS ENUM ('PRINCIPAL', 'SECONDAIRE', 'SUPERVISEUR', 'VALIDATEUR', 'PARTICIPANT');

-- CreateEnum
CREATE TYPE "PtbaDeliverableStatus" AS ENUM ('A_PRODUIRE', 'SOUMIS', 'A_CORRIGER', 'VALIDE');

-- CreateEnum
CREATE TYPE "PtbaPrerequisiteStatus" AS ENUM ('A_LEVER', 'EN_COURS', 'LEVE', 'ABANDONNE');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "RefKind" ADD VALUE 'PTBA_BUDGET_NATURE';
ALTER TYPE "RefKind" ADD VALUE 'PTBA_DELIVERABLE_TYPE';
ALTER TYPE "RefKind" ADD VALUE 'PTBA_PREREQUISITE_CATEGORY';

-- AlterTable
ALTER TABLE "PtbaActivity" ADD COLUMN     "spendingSource" TEXT,
ADD COLUMN     "spendingUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "spendingUpdatedById" TEXT;

-- CreateTable
CREATE TABLE "PtbaActivityRole" (
    "id" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "PtbaRole" NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "endReason" TEXT,
    "assignedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PtbaActivityRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PtbaBudgetLine" (
    "id" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "natureId" TEXT NOT NULL,
    "planned" DECIMAL(16,2) NOT NULL DEFAULT 0,
    "q1" DECIMAL(16,2),
    "q2" DECIMAL(16,2),
    "q3" DECIMAL(16,2),
    "q4" DECIMAL(16,2),
    "source" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PtbaBudgetLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PtbaDeliverable" (
    "id" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "rank" INTEGER NOT NULL DEFAULT 0,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "typeId" TEXT,
    "mandatory" BOOLEAN NOT NULL DEFAULT true,
    "plannedDate" DATE,
    "actualDate" DATE,
    "producerId" TEXT,
    "validatorId" TEXT,
    "status" "PtbaDeliverableStatus" NOT NULL DEFAULT 'A_PRODUIRE',
    "comment" TEXT,
    "link" TEXT,
    "fileName" TEXT,
    "mimeType" TEXT,
    "size" INTEGER,
    "storageKey" TEXT,
    "submittedAt" TIMESTAMP(3),
    "submittedById" TEXT,
    "validatedAt" TIMESTAMP(3),
    "validatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PtbaDeliverable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PtbaPrerequisite" (
    "id" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "rank" INTEGER NOT NULL DEFAULT 0,
    "description" TEXT NOT NULL,
    "categoryId" TEXT,
    "blocking" BOOLEAN NOT NULL DEFAULT false,
    "ownerId" TEXT,
    "expectedDate" DATE,
    "status" "PtbaPrerequisiteStatus" NOT NULL DEFAULT 'A_LEVER',
    "comment" TEXT,
    "fileName" TEXT,
    "mimeType" TEXT,
    "size" INTEGER,
    "storageKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PtbaPrerequisite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PtbaActivityRole_activityId_role_endDate_idx" ON "PtbaActivityRole"("activityId", "role", "endDate");

-- CreateIndex
CREATE INDEX "PtbaActivityRole_userId_endDate_idx" ON "PtbaActivityRole"("userId", "endDate");

-- CreateIndex
CREATE UNIQUE INDEX "PtbaBudgetLine_activityId_natureId_key" ON "PtbaBudgetLine"("activityId", "natureId");

-- CreateIndex
CREATE INDEX "PtbaDeliverable_activityId_rank_idx" ON "PtbaDeliverable"("activityId", "rank");

-- CreateIndex
CREATE INDEX "PtbaPrerequisite_activityId_rank_idx" ON "PtbaPrerequisite"("activityId", "rank");

-- AddForeignKey
ALTER TABLE "PtbaActivity" ADD CONSTRAINT "PtbaActivity_spendingUpdatedById_fkey" FOREIGN KEY ("spendingUpdatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtbaActivityRole" ADD CONSTRAINT "PtbaActivityRole_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "PtbaActivity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtbaActivityRole" ADD CONSTRAINT "PtbaActivityRole_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtbaActivityRole" ADD CONSTRAINT "PtbaActivityRole_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtbaBudgetLine" ADD CONSTRAINT "PtbaBudgetLine_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "PtbaActivity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtbaBudgetLine" ADD CONSTRAINT "PtbaBudgetLine_natureId_fkey" FOREIGN KEY ("natureId") REFERENCES "RefItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtbaDeliverable" ADD CONSTRAINT "PtbaDeliverable_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "PtbaActivity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtbaDeliverable" ADD CONSTRAINT "PtbaDeliverable_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "RefItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtbaDeliverable" ADD CONSTRAINT "PtbaDeliverable_producerId_fkey" FOREIGN KEY ("producerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtbaDeliverable" ADD CONSTRAINT "PtbaDeliverable_validatorId_fkey" FOREIGN KEY ("validatorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtbaDeliverable" ADD CONSTRAINT "PtbaDeliverable_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtbaDeliverable" ADD CONSTRAINT "PtbaDeliverable_validatedById_fkey" FOREIGN KEY ("validatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtbaPrerequisite" ADD CONSTRAINT "PtbaPrerequisite_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "PtbaActivity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtbaPrerequisite" ADD CONSTRAINT "PtbaPrerequisite_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "RefItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtbaPrerequisite" ADD CONSTRAINT "PtbaPrerequisite_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
