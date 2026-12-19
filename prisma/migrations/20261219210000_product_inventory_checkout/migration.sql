ALTER TABLE "products"
ADD COLUMN "stockQuantity" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "products"
DROP COLUMN "inStock";

ALTER TABLE "payments"
ALTER COLUMN "bookingId" DROP NOT NULL;

ALTER TABLE "payments"
ADD COLUMN "productOrderId" UUID;

ALTER TABLE "payments"
ADD COLUMN "expiresAt" TIMESTAMP(3);

ALTER TABLE "payments"
DROP CONSTRAINT "payments_bookingId_fkey";

ALTER TABLE "payments"
ADD CONSTRAINT "payments_bookingId_fkey"
FOREIGN KEY ("bookingId") REFERENCES "bookings"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payments"
ADD CONSTRAINT "payments_productOrderId_fkey"
FOREIGN KEY ("productOrderId") REFERENCES "product_orders"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "payments_productOrderId_idx" ON "payments"("productOrderId");

ALTER TABLE "payments"
ADD CONSTRAINT "payments_exactly_one_order_check"
CHECK (
  ("bookingId" IS NOT NULL AND "productOrderId" IS NULL)
  OR ("bookingId" IS NULL AND "productOrderId" IS NOT NULL)
);
