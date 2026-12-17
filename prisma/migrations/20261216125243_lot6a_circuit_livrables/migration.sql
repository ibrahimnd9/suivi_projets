-- AlterEnum
ALTER TYPE "DeliverableStatus" ADD VALUE 'A_CORRIGER';

-- AlterTable
ALTER TABLE "Deliverable" ADD COLUMN     "diligenceId" TEXT,
ADD COLUMN     "reviewComment" TEXT,
ADD COLUMN     "submittedAt" TIMESTAMP(3),
ADD COLUMN     "validatedAt" TIMESTAMP(3),
ADD COLUMN     "validatedById" TEXT,
ADD COLUMN     "validatorId" TEXT,
ADD COLUMN     "validatorTeamId" TEXT;

-- CreateIndex
CREATE INDEX "Deliverable_validatorId_idx" ON "Deliverable"("validatorId");

-- CreateIndex
CREATE INDEX "Deliverable_validatorTeamId_idx" ON "Deliverable"("validatorTeamId");

-- CreateIndex
CREATE INDEX "Deliverable_diligenceId_idx" ON "Deliverable"("diligenceId");

-- AddForeignKey
ALTER TABLE "Deliverable" ADD CONSTRAINT "Deliverable_validatorId_fkey" FOREIGN KEY ("validatorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deliverable" ADD CONSTRAINT "Deliverable_validatorTeamId_fkey" FOREIGN KEY ("validatorTeamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deliverable" ADD CONSTRAINT "Deliverable_validatedById_fkey" FOREIGN KEY ("validatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deliverable" ADD CONSTRAINT "Deliverable_diligenceId_fkey" FOREIGN KEY ("diligenceId") REFERENCES "Diligence"("id") ON DELETE SET NULL ON UPDATE CASCADE;
