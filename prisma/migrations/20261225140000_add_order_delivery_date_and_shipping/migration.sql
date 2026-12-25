ALTER TABLE "product_orders" ADD COLUMN "deliveryDate" TIMESTAMP(3),
ADD COLUMN "shippingOption" TEXT,
ADD COLUMN "shippingKobo" INTEGER NOT NULL DEFAULT 0;
