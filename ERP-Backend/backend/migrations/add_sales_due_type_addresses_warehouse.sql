-- Satış: termin tarihi, malzeme tipi anlık görüntüsü, teslimat/fatura adres ve depo alanları.
-- Tenant şemalarında çalıştırın (ör. her tenant için).

ALTER TABLE sales_order_headers
  ADD COLUMN IF NOT EXISTS due_date DATE NULL;
CREATE INDEX IF NOT EXISTS ix_sales_order_headers_due_date ON sales_order_headers (due_date);

ALTER TABLE sales_order_lines
  ADD COLUMN IF NOT EXISTS material_type_snapshot VARCHAR(40) NULL;

ALTER TABLE sales_delivery_headers
  ADD COLUMN IF NOT EXISTS ship_to_address_snapshot TEXT NULL;
ALTER TABLE sales_delivery_headers
  ADD COLUMN IF NOT EXISTS warehouse_id UUID NULL REFERENCES warehouses (id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS ix_sales_delivery_headers_warehouse_id ON sales_delivery_headers (warehouse_id);

ALTER TABLE sales_invoice_headers
  ADD COLUMN IF NOT EXISTS ship_to_address_snapshot TEXT NULL;
ALTER TABLE sales_invoice_headers
  ADD COLUMN IF NOT EXISTS billing_address_snapshot TEXT NULL;
ALTER TABLE sales_invoice_headers
  ADD COLUMN IF NOT EXISTS warehouse_id UUID NULL REFERENCES warehouses (id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS ix_sales_invoice_headers_warehouse_id ON sales_invoice_headers (warehouse_id);
