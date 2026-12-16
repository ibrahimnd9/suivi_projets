-- CreateTable
CREATE TABLE "Charter" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedById" TEXT,

    CONSTRAINT "Charter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CharterAcceptance" (
    "id" TEXT NOT NULL,
    "charterId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ipAddress" TEXT,

    CONSTRAINT "CharterAcceptance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Charter_version_key" ON "Charter"("version");

-- CreateIndex
CREATE INDEX "CharterAcceptance_userId_idx" ON "CharterAcceptance"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "CharterAcceptance_charterId_userId_key" ON "CharterAcceptance"("charterId", "userId");

-- AddForeignKey
ALTER TABLE "Charter" ADD CONSTRAINT "Charter_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CharterAcceptance" ADD CONSTRAINT "CharterAcceptance_charterId_fkey" FOREIGN KEY ("charterId") REFERENCES "Charter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CharterAcceptance" ADD CONSTRAINT "CharterAcceptance_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
