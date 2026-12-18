CREATE TYPE "ProductOrderStatus" AS ENUM (
    'PENDING',
    'UNDER_REVIEW',
    'AWAITING_CUSTOMER',
    'CONFIRMED',
    'FULFILLED',
    'CANCELLED',
    'REJECTED'
);

ALTER TYPE "NotificationType" ADD VALUE 'PRODUCT_ORDER_RECEIVED';
ALTER TYPE "NotificationType" ADD VALUE 'PRODUCT_ORDER_QUOTED';

ALTER TABLE "bookings"
ADD COLUMN "legacyProductOrder" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "product_orders" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "status" "ProductOrderStatus" NOT NULL DEFAULT 'PENDING',
    "customerId" UUID NOT NULL,
    "contactName" TEXT NOT NULL,
    "contactEmail" TEXT,
    "contactPhone" TEXT NOT NULL,
    "deliveryAddress" TEXT,
    "deliveryCity" TEXT,
    "deliveryState" TEXT,
    "deliveryNotes" TEXT,
    "customerNotes" TEXT,
    "adminNotes" TEXT,
    "quotedAmountKobo" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_orders_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "product_order_items" (
    "id" UUID NOT NULL,
    "productOrderId" UUID NOT NULL,
    "productId" UUID,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPriceKobo" INTEGER,
    "totalKobo" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_order_items_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "product_orders_reference_key" ON "product_orders"("reference");
CREATE INDEX "product_orders_status_createdAt_idx" ON "product_orders"("status", "createdAt");
CREATE INDEX "product_orders_customerId_idx" ON "product_orders"("customerId");
CREATE INDEX "product_orders_contactPhone_idx" ON "product_orders"("contactPhone");
CREATE INDEX "product_orders_contactEmail_idx" ON "product_orders"("contactEmail");
CREATE INDEX "product_order_items_productOrderId_idx" ON "product_order_items"("productOrderId");
CREATE INDEX "product_order_items_productId_idx" ON "product_order_items"("productId");

ALTER TABLE "product_orders"
ADD CONSTRAINT "product_orders_customerId_fkey"
FOREIGN KEY ("customerId") REFERENCES "customers"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "product_order_items"
ADD CONSTRAINT "product_order_items_productOrderId_fkey"
FOREIGN KEY ("productOrderId") REFERENCES "product_orders"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "product_order_items"
ADD CONSTRAINT "product_order_items_productId_fkey"
FOREIGN KEY ("productId") REFERENCES "products"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "notifications"
ADD COLUMN "productOrderId" UUID;

CREATE INDEX "notifications_productOrderId_idx" ON "notifications"("productOrderId");

ALTER TABLE "notifications"
ADD CONSTRAINT "notifications_productOrderId_fkey"
FOREIGN KEY ("productOrderId") REFERENCES "product_orders"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "product_orders" (
    "id",
    "reference",
    "status",
    "customerId",
    "contactName",
    "contactEmail",
    "contactPhone",
    "deliveryAddress",
    "deliveryCity",
    "deliveryState",
    "deliveryNotes",
    "customerNotes",
    "quotedAmountKobo",
    "createdAt",
    "updatedAt"
)
SELECT
    b."id",
    b."reference",
    CASE b."status"::TEXT
        WHEN 'AWAITING_QUOTE' THEN 'UNDER_REVIEW'
        WHEN 'AWAITING_PAYMENT' THEN 'AWAITING_CUSTOMER'
        WHEN 'ASSIGNED' THEN 'CONFIRMED'
        WHEN 'IN_PROGRESS' THEN 'CONFIRMED'
        WHEN 'COMPLETED' THEN 'FULFILLED'
        ELSE b."status"::TEXT
    END::"ProductOrderStatus",
    b."customerId",
    b."contactName",
    b."contactEmail",
    b."contactPhone",
    b."addressLine",
    b."city",
    b."state",
    b."locationNotes",
    b."customerNotes",
    b."quotedAmountKobo",
    b."createdAt",
    b."updatedAt"
FROM "bookings" b
JOIN "services" s ON s."id" = b."serviceId"
WHERE s."kind"::TEXT = 'PRODUCT_ORDER';

INSERT INTO "product_order_items" (
    "id",
    "productOrderId",
    "productId",
    "description",
    "quantity",
    "unitPriceKobo",
    "totalKobo",
    "createdAt"
)
SELECT
    bi."id",
    bi."bookingId",
    bi."productId",
    bi."description",
    bi."quantity",
    bi."unitPriceKobo",
    bi."totalKobo",
    bi."createdAt"
FROM "booking_items" bi
JOIN "bookings" b ON b."id" = bi."bookingId"
WHERE b."legacyProductOrder" = false
  AND EXISTS (
      SELECT 1
      FROM "services" s
      WHERE s."id" = b."serviceId"
        AND s."kind"::TEXT = 'PRODUCT_ORDER'
  );

UPDATE "bookings" b
SET "legacyProductOrder" = true
FROM "services" s
WHERE s."id" = b."serviceId"
  AND s."kind"::TEXT = 'PRODUCT_ORDER';

UPDATE "services"
SET "kind" = 'GENERAL',
    "isActive" = false
WHERE "kind"::TEXT = 'PRODUCT_ORDER';

ALTER TYPE "ServiceKind" RENAME TO "ServiceKind_old";
CREATE TYPE "ServiceKind" AS ENUM (
    'JANITORIAL',
    'WASTE_MANAGEMENT',
    'FUMIGATION',
    'DESIGN',
    'MOVING',
    'ERRAND',
    'LOGISTICS',
    'GENERAL'
);
ALTER TABLE "services"
ALTER COLUMN "kind" DROP DEFAULT;
ALTER TABLE "services"
ALTER COLUMN "kind" TYPE "ServiceKind"
USING ("kind"::TEXT::"ServiceKind");
ALTER TABLE "services"
ALTER COLUMN "kind" SET DEFAULT 'GENERAL';
DROP TYPE "ServiceKind_old";
