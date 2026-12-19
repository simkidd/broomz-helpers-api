-- DropForeignKey
ALTER TABLE "payments"
DROP CONSTRAINT IF EXISTS "payments_productOrderId_fkey";

-- DropIndex
DROP INDEX IF EXISTS "notifications_productOrderId_idx";