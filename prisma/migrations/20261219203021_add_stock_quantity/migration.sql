-- DropForeignKey
ALTER TABLE "payments" DROP CONSTRAINT "payments_productOrderId_fkey";

-- DropIndex
DROP INDEX "notifications_productOrderId_idx";

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_productOrderId_fkey" FOREIGN KEY ("productOrderId") REFERENCES "product_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
