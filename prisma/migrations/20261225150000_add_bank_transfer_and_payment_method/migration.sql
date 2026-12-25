ALTER TABLE "product_orders" ADD COLUMN "paymentMethod" TEXT;

ALTER TABLE "business_settings" ADD COLUMN "bankName" TEXT,
ADD COLUMN "bankAccountName" TEXT,
ADD COLUMN "bankAccountNumber" TEXT;
