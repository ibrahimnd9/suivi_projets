-- AlterTable
ALTER TABLE "PtbaActivity" ADD COLUMN     "legacyCode" TEXT,
ADD COLUMN     "ptbaResultId" TEXT,
ADD COLUMN     "rank" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "PtbaYear" ADD COLUMN     "endDate" DATE,
ADD COLUMN     "startDate" DATE;

-- CreateTable
CREATE TABLE "PtbaAxis" (
    "id" TEXT NOT NULL,
    "yearId" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "legacyCode" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "reference" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "unclassified" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PtbaAxis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PtbaObjective" (
    "id" TEXT NOT NULL,
    "axisId" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "legacyCode" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "priorityId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PtbaObjective_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PtbaResult" (
    "id" TEXT NOT NULL,
    "objectiveId" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "legacyCode" TEXT,
    "statement" TEXT NOT NULL,
    "description" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PtbaResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PtbaIndicator" (
    "id" TEXT NOT NULL,
    "resultId" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "definition" TEXT,
    "unit" TEXT,
    "baseline" DECIMAL(16,2),
    "target" DECIMAL(16,2),
    "frequency" "KpiFrequency" NOT NULL DEFAULT 'ANNUELLE',
    "direction" "KpiDirection" NOT NULL DEFAULT 'HAUSSE',
    "source" TEXT,
    "ownerId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PtbaIndicator_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PtbaActivityIndicator" (
    "activityId" TEXT NOT NULL,
    "indicatorId" TEXT NOT NULL,

    CONSTRAINT "PtbaActivityIndicator_pkey" PRIMARY KEY ("activityId","indicatorId")
);

-- CreateIndex
CREATE INDEX "PtbaAxis_yearId_rank_idx" ON "PtbaAxis"("yearId", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "PtbaAxis_yearId_code_key" ON "PtbaAxis"("yearId", "code");

-- CreateIndex
CREATE INDEX "PtbaObjective_axisId_rank_idx" ON "PtbaObjective"("axisId", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "PtbaObjective_axisId_code_key" ON "PtbaObjective"("axisId", "code");

-- CreateIndex
CREATE INDEX "PtbaResult_objectiveId_rank_idx" ON "PtbaResult"("objectiveId", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "PtbaResult_objectiveId_code_key" ON "PtbaResult"("objectiveId", "code");

-- CreateIndex
CREATE INDEX "PtbaIndicator_resultId_rank_idx" ON "PtbaIndicator"("resultId", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "PtbaIndicator_resultId_code_key" ON "PtbaIndicator"("resultId", "code");

-- CreateIndex
CREATE INDEX "PtbaActivityIndicator_indicatorId_idx" ON "PtbaActivityIndicator"("indicatorId");

-- CreateIndex
CREATE INDEX "PtbaActivity_ptbaResultId_rank_idx" ON "PtbaActivity"("ptbaResultId", "rank");

-- AddForeignKey
ALTER TABLE "PtbaAxis" ADD CONSTRAINT "PtbaAxis_yearId_fkey" FOREIGN KEY ("yearId") REFERENCES "PtbaYear"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtbaObjective" ADD CONSTRAINT "PtbaObjective_axisId_fkey" FOREIGN KEY ("axisId") REFERENCES "PtbaAxis"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtbaObjective" ADD CONSTRAINT "PtbaObjective_priorityId_fkey" FOREIGN KEY ("priorityId") REFERENCES "RefItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtbaResult" ADD CONSTRAINT "PtbaResult_objectiveId_fkey" FOREIGN KEY ("objectiveId") REFERENCES "PtbaObjective"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtbaIndicator" ADD CONSTRAINT "PtbaIndicator_resultId_fkey" FOREIGN KEY ("resultId") REFERENCES "PtbaResult"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtbaIndicator" ADD CONSTRAINT "PtbaIndicator_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtbaActivityIndicator" ADD CONSTRAINT "PtbaActivityIndicator_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "PtbaActivity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtbaActivityIndicator" ADD CONSTRAINT "PtbaActivityIndicator_indicatorId_fkey" FOREIGN KEY ("indicatorId") REFERENCES "PtbaIndicator"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PtbaActivity" ADD CONSTRAINT "PtbaActivity_ptbaResultId_fkey" FOREIGN KEY ("ptbaResultId") REFERENCES "PtbaResult"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
