-- CreateEnum
CREATE TYPE "MessageStatus" AS ENUM ('queued', 'dispatched', 'sent', 'delivered', 'failed');

-- AlterTable
ALTER TABLE "Device" ADD COLUMN     "outboundSeenAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "OutboundMessage" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "environment" "Environment" NOT NULL,
    "deviceId" TEXT NOT NULL,
    "reference" TEXT,
    "idempotencyKey" TEXT,
    "toEnc" TEXT,
    "bodyEnc" TEXT,
    "toMasked" TEXT NOT NULL,
    "status" "MessageStatus" NOT NULL DEFAULT 'queued',
    "failureReason" TEXT,
    "dispatchedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutboundMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OutboundMessage_deviceId_status_createdAt_idx" ON "OutboundMessage"("deviceId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "OutboundMessage_organizationId_createdAt_idx" ON "OutboundMessage"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "OutboundMessage_status_createdAt_idx" ON "OutboundMessage"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "OutboundMessage_applicationId_environment_idempotencyKey_key" ON "OutboundMessage"("applicationId", "environment", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "OutboundMessage" ADD CONSTRAINT "OutboundMessage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboundMessage" ADD CONSTRAINT "OutboundMessage_applicationId_organizationId_fkey" FOREIGN KEY ("applicationId", "organizationId") REFERENCES "Application"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutboundMessage" ADD CONSTRAINT "OutboundMessage_deviceId_organizationId_fkey" FOREIGN KEY ("deviceId", "organizationId") REFERENCES "Device"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
