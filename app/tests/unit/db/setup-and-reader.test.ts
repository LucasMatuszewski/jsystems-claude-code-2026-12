import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb } from "../../support/db-template";
import { assertMigrationsCurrent, openReader } from "@/server/db/connections";
import {
  CUSTOMER_HISTORY_SQL,
  ORDER_ITEMS_SQL,
  findProductsByName,
  getCustomerHistory,
  getOrderWithItems,
  getProduct,
  listCategories,
  listReasonCategories,
} from "@/server/db/read-queries";
import { migrate } from "../../../scripts/db-migrate.mjs";
import { setup } from "../../../scripts/db-setup.mjs";

const appRoot = path.resolve(__dirname, "..", "..", "..");
const migrationsDir = path.join(appRoot, "db", "migrations");

const tmp = createTestDb();
afterAll(() => tmp.cleanup());

function counts(file: string) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const out: Record<string, number> = {};
    for (const t of ["products", "customers", "orders", "order_items", "complaints"]) {
      out[t] = (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
    }
    return out;
  } finally {
    db.close();
  }
}

describe("db:setup", () => {
  it("builds the sample data, indexes, app tables and schema_migrations", () => {
    expect(counts(tmp.path)).toEqual({ products: 60, customers: 800, orders: 5042, order_items: 6880, complaints: 435 });
    const db = new DatabaseSync(tmp.path, { readOnly: true });
    const names = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name);
    for (const t of ["cases", "case_photos", "assessments", "rule_results", "jev_judgments", "decisions", "chat_messages", "schema_migrations"]) {
      expect(names).toContain(t);
    }
    expect(names).not.toContain("analytics_audit_log");
    const idx = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as { name: string }[]).map((r) => r.name);
    for (const i of ["ix_order_items_order", "ix_orders_customer", "ix_complaints_order", "ix_complaints_product_type_created", "ix_complaints_created", "ix_products_name"]) {
      expect(idx).toContain(i);
    }
    const max = db.prepare("SELECT MAX(version) AS v FROM schema_migrations").get() as { v: number };
    expect(max.v).toBe(2);
    db.close();
  });

  it("is idempotent: running setup twice changes nothing", () => {
    const dir = fs.mkdtempSync(path.join(path.dirname(tmp.path), "setup-"));
    const file = path.join(dir, "lab.db");
    const first = setup(file, { quiet: true });
    const second = setup(file, { quiet: true });
    expect(first.applied).toEqual([1, 2]);
    expect(second.applied).toEqual([]);
    expect(second.counts).toEqual(first.counts);
    expect(fs.existsSync(path.join(dir, "uploads"))).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe("assertMigrationsCurrent", () => {
  it("passes on a current database and throws the Polish message on version 1", () => {
    const reader = openReader(tmp.path);
    expect(() => assertMigrationsCurrent(reader, migrationsDir)).not.toThrow();
    reader.close();

    const dir = fs.mkdtempSync(path.join(path.dirname(tmp.path), "v1-"));
    const v1Dir = path.join(dir, "migrations");
    fs.mkdirSync(v1Dir);
    fs.copyFileSync(path.join(migrationsDir, "001_indexes_sample_data.sql"), path.join(v1Dir, "001_indexes_sample_data.sql"));
    const file = path.join(dir, "lab.db");
    // sample tables only (copy template, drop to version 1 state)
    fs.copyFileSync(tmp.path, file);
    const w = new DatabaseSync(file);
    w.exec("DELETE FROM schema_migrations WHERE version = 2");
    w.close();
    const r = openReader(file);
    expect(() => assertMigrationsCurrent(r, migrationsDir)).toThrow("Uruchom npm run db:migrate");
    r.close();
    // migrate() is a no-op-safe re-run on this DB path only when 002 is absent: not exercised here.
    expect(typeof migrate).toBe("function");
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe("reader connection", () => {
  let reader: DatabaseSync;
  beforeAll(() => {
    reader = openReader(tmp.path);
  });
  afterAll(() => reader.close());

  const rejected = [
    "INSERT INTO products (name, category, price, supplier) VALUES ('x', 'y', 1, 'z')",
    "UPDATE products SET price = 0",
    "DELETE FROM products",
    "DROP TABLE products",
    "CREATE TABLE evil (a)",
    "ATTACH DATABASE ':memory:' AS other",
    "PRAGMA journal_mode = DELETE",
    "PRAGMA query_only = OFF",
    "WITH x AS (SELECT 1) DELETE FROM products",
    "SELECT load_extension('x')",
    "SELECT readfile('C:/Windows/win.ini')",
  ];
  it.each(rejected)("rejects: %s", (sql) => {
    expect(() => reader.prepare(sql).run()).toThrow();
    expect(counts(tmp.path).products).toBe(60);
  });

  it("allows plain SELECT, WITH SELECT, recursive CTE and json functions", () => {
    expect(reader.prepare("SELECT COUNT(*) AS n FROM products").get()).toMatchObject({ n: 60 });
    expect(reader.prepare("WITH x AS (SELECT 1 AS a) SELECT a FROM x").get()).toMatchObject({ a: 1 });
    expect(reader.prepare("WITH RECURSIVE r(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM r WHERE n < 5) SELECT SUM(n) AS s FROM r").get()).toMatchObject({ s: 15 });
    expect(reader.prepare("SELECT json_extract('{\"a\":2}', '$.a') AS a").get()).toMatchObject({ a: 2 });
  });
});

describe("writer isolation (TAC-05)", () => {
  it("no file in src/ except case-repository imports openWriter", () => {
    const srcRoot = path.join(appRoot, "src");
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|tsx|mjs|js)$/.test(e.name) && fs.readFileSync(p, "utf-8").includes("openWriter")) {
          offenders.push(path.relative(srcRoot, p).replaceAll("\\", "/"));
        }
      }
    };
    walk(srcRoot);
    // connections.ts defines it; case-repository.ts is the only importer.
    expect(offenders.sort()).toEqual(["server/db/case-repository.ts", "server/db/connections.ts"]);
  });
});

describe("read queries", () => {
  let reader: DatabaseSync;
  beforeAll(() => {
    reader = openReader(tmp.path);
  });
  afterAll(() => reader.close());

  it("getOrderWithItems returns a multi-item order", () => {
    const order = getOrderWithItems(reader, 27);
    expect(order).toMatchObject({ id: 27, customerId: 300, orderDate: "2024-07-10", status: "completed" });
    expect(order?.items.map((i) => [i.productId, i.quantity, i.unitPrice])).toEqual([
      [33, 1, 1333.32],
      [7, 1, 3532],
      [27, 2, 1010.55],
    ]);
    expect(order?.items[1]).toMatchObject({ name: "Nexon Tab S8", category: "tablet", supplier: "TechSource Shenzhen" });
    expect(getOrderWithItems(reader, 999999)).toBeNull();
  });

  it("getCustomerHistory returns newest first with count of all rows and unreliable marker", () => {
    const row = reader
      .prepare("SELECT o.customer_id AS cid, COUNT(*) AS n FROM complaints c JOIN orders o ON o.id = c.order_id GROUP BY o.customer_id ORDER BY n DESC, cid LIMIT 1")
      .get() as { cid: number; n: number };
    const all = getCustomerHistory(reader, row.cid, 100);
    expect(all.count).toBe(row.n);
    expect(all.items).toHaveLength(row.n);
    const dates = all.items.map((i) => i.date);
    expect([...dates].sort().reverse()).toEqual(dates);
    expect(all.items.every((i) => i.unreliableReference === true)).toBe(true);
    const limited = getCustomerHistory(reader, row.cid, 1);
    expect(limited.count).toBe(row.n);
    expect(limited.items).toHaveLength(1);
    expect(all.items[0]).toEqual(
      expect.objectContaining({ complaintId: expect.any(Number), orderId: expect.any(Number), productName: expect.any(String), historicalDecision: expect.any(String) }),
    );
    expect(getCustomerHistory(reader, 999999)).toEqual({ count: 0, items: [] });
  });

  it("product and category lookups", () => {
    expect(getProduct(reader, 1)).toEqual({ id: 1, name: "Nexon X15", category: "laptop", price: 6642.81, supplier: "TechSource Shenzhen" });
    expect(getProduct(reader, 9999)).toBeNull();
    expect(findProductsByName(reader, "nexon x15").map((p) => p.id)).toEqual([1]);
    expect(findProductsByName(reader, "nexon")).toEqual([]);
    expect(listCategories(reader)).toEqual(["headphones", "laptop", "monitor", "router", "smartphone", "smartwatch", "tablet"]);
    expect(listReasonCategories(reader)).toContain("battery issue");
  });
});

describe("query plans (D-304)", () => {
  const db = new DatabaseSync(tmp.path, { readOnly: true });
  afterAll(() => db.close());
  const plan = (sql: string, ...params: (string | number)[]) =>
    (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as { detail: string }[]).map((r) => r.detail);

  it("order items use ix_order_items_order", () => {
    expect(plan(ORDER_ITEMS_SQL, 27).join("\n")).toContain("USING INDEX ix_order_items_order (order_id=?)");
  });
  it("customer history uses ix_orders_customer and ix_complaints_order", () => {
    const p = plan(CUSTOMER_HISTORY_SQL, 300, 20).join("\n");
    expect(p).toContain("ix_orders_customer");
    expect(p).toContain("ix_complaints_order");
  });
  it("complaints per supplier and month uses ix_complaints_created", () => {
    const p = plan(
      `SELECT p.supplier, substr(c.created_at, 1, 7) AS month, COUNT(*) FROM complaints c JOIN products p ON p.id = c.product_id
       WHERE c.created_at > ? GROUP BY p.supplier, month`,
      "2025-01-01",
    ).join("\n");
    expect(p).toContain("ix_complaints_created");
  });
  it("returns of a product by name in a quarter use ix_products_name and ix_complaints_product_type_created", () => {
    const p = plan(
      `SELECT COUNT(*) FROM complaints c JOIN products p ON p.id = c.product_id
       WHERE p.name = ? AND c.type = 'return' AND c.created_at > ? AND c.created_at < ?`,
      "Nexon X15",
      "2025-01-01",
      "2025-04-01",
    ).join("\n");
    expect(p).toContain("ix_products_name");
    expect(p).toContain("ix_complaints_product_type_created");
  });
});
