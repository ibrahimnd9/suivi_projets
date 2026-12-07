-- CreateEnum
CREATE TYPE "DeadlineRequestStatus" AS ENUM ('EN_ATTENTE', 'APPROUVEE', 'REJETEE');

-- AlterTable
ALTER TABLE "Diligence" ADD COLUMN     "delayReason" TEXT,
ADD COLUMN     "expectedDate" DATE,
ADD COLUMN     "progress" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN     "reviewComment" TEXT,
ADD COLUMN     "submittedAt" TIMESTAMP(3),
ADD COLUMN     "suspendedAt" TIMESTAMP(3),
ADD COLUMN     "suspensionReason" TEXT,
ADD COLUMN     "validatedAt" TIMESTAMP(3),
ADD COLUMN     "validatorId" TEXT;

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "diligenceId" TEXT,
ADD COLUMN     "workItemId" TEXT;

-- CreateTable
CREATE TABLE "DiligenceContribution" (
    "id" TEXT NOT NULL,
    "diligenceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "weight" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "progress" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "description" TEXT,
    "comment" TEXT,
    "dueDate" DATE,
    "doneAt" TIMESTAMP(3),
    "required" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DiligenceContribution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiligenceDeadlineRequest" (
    "id" TEXT NOT NULL,
    "diligenceId" TEXT NOT NULL,
    "requestedById" TEXT,
    "requestedDate" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "DeadlineRequestStatus" NOT NULL DEFAULT 'EN_ATTENTE',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionComment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiligenceDeadlineRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DiligenceContribution_userId_idx" ON "DiligenceContribution"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "DiligenceContribution_diligenceId_userId_key" ON "DiligenceContribution"("diligenceId", "userId");

-- CreateIndex
CREATE INDEX "DiligenceDeadlineRequest_diligenceId_status_idx" ON "DiligenceDeadlineRequest"("diligenceId", "status");

-- CreateIndex
CREATE INDEX "Diligence_validatorId_idx" ON "Diligence"("validatorId");

-- CreateIndex
CREATE INDEX "Document_workItemId_idx" ON "Document"("workItemId");

-- CreateIndex
CREATE INDEX "Document_diligenceId_idx" ON "Document"("diligenceId");

-- AddForeignKey
ALTER TABLE "Diligence" ADD CONSTRAINT "Diligence_validatorId_fkey" FOREIGN KEY ("validatorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiligenceContribution" ADD CONSTRAINT "DiligenceContribution_diligenceId_fkey" FOREIGN KEY ("diligenceId") REFERENCES "Diligence"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiligenceContribution" ADD CONSTRAINT "DiligenceContribution_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiligenceDeadlineRequest" ADD CONSTRAINT "DiligenceDeadlineRequest_diligenceId_fkey" FOREIGN KEY ("diligenceId") REFERENCES "Diligence"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiligenceDeadlineRequest" ADD CONSTRAINT "DiligenceDeadlineRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiligenceDeadlineRequest" ADD CONSTRAINT "DiligenceDeadlineRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_workItemId_fkey" FOREIGN KEY ("workItemId") REFERENCES "WorkItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_diligenceId_fkey" FOREIGN KEY ("diligenceId") REFERENCES "Diligence"("id") ON DELETE SET NULL ON UPDATE CASCADE;
