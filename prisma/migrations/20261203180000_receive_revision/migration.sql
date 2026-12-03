-- CreateTable
CREATE TABLE "ReceiveRevision" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "moduleId" TEXT NOT NULL,
    "producer" TEXT NOT NULL,
    "revision" BIGINT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReceiveRevision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReceiveRevision_userId_moduleId_producer_key" ON "ReceiveRevision"("userId", "moduleId", "producer");

-- AddForeignKey
ALTER TABLE "ReceiveRevision" ADD CONSTRAINT "ReceiveRevision_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
