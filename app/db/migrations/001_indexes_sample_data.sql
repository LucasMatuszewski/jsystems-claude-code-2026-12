-- Indexes for agent lookups and analytics on the sample tables (ADR-003 D-304).
CREATE INDEX ix_order_items_order ON order_items(order_id);
CREATE INDEX ix_orders_customer ON orders(customer_id);
CREATE INDEX ix_complaints_order ON complaints(order_id);
CREATE INDEX ix_complaints_product_type_created ON complaints(product_id, type, created_at);
CREATE INDEX ix_complaints_created ON complaints(created_at);
CREATE INDEX ix_products_name ON products(name);
