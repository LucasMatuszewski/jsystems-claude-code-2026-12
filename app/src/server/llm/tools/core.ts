// Read-only case chat tools (ADR-001 §3.4). No `server-only` so tests can import it. No tool writes or runs SQL text.
import type { DatabaseSync } from "node:sqlite";
import { tool } from "ai";
import { z } from "zod";
import { getCustomerHistory, getOrderWithItems } from "@/server/db/read-queries";
import type { Kb } from "@/server/kb/core";

export type CaseToolsDeps = { reader: DatabaseSync; kb: Kb };

const id = z.number().int().positive();

export function createCaseTools(deps: CaseToolsDeps) {
  return {
    lookupOrder: tool({
      description:
        "Szukaj zamówienia po numerze (orderId). Zwraca status, datę zamówienia, pozycje i numer klienta. Tylko odczyt. / Look up one order by id (read-only).",
      inputSchema: z.object({ orderId: id.describe("Numer zamówienia") }),
      execute: async ({ orderId }) => {
        const o = getOrderWithItems(deps.reader, orderId);
        if (!o) return { found: false as const };
        return {
          found: true as const,
          order: {
            id: o.id,
            status: o.status,
            order_date: o.orderDate,
            customer_id: o.customerId,
            items: o.items.map((i) => ({ name: i.name, category: i.category, quantity: i.quantity })),
          },
        };
      },
    }),
    lookupComplaintHistory: tool({
      description:
        "Wcześniejsze reklamacje i zwroty klienta (maks. 20 wierszy). Podaj customerId albo orderId. Decyzje historyczne nie są precedensem. Tylko odczyt. / Earlier complaints and returns of a customer (read-only).",
      inputSchema: z.object({
        customerId: id.optional().describe("Numer klienta"),
        orderId: id.optional().describe("Numer zamówienia klienta, jeśli nie znamy numeru klienta"),
      }),
      execute: async ({ customerId, orderId }) => {
        let customer = customerId;
        if (customer === undefined && orderId !== undefined) {
          customer = getOrderWithItems(deps.reader, orderId)?.customerId;
        }
        if (customer === undefined) return { found: false as const };
        const h = getCustomerHistory(deps.reader, customer, 20);
        return {
          found: true as const,
          customer_id: customer,
          count: h.count,
          items: h.items.map((r) => ({
            date: r.date,
            order_id: r.orderId,
            product: r.productName,
            type: r.type,
            reason_category: r.reasonCategory,
            historical_decision: r.historicalDecision,
            unreliable_reference: true as const,
          })),
        };
      },
    }),
    searchProductCards: tool({
      description:
        "Przeszukaj karty produktów (specyfikacja, gwarancja i zwroty, znane problemy). Zwraca do 3 sekcji. Tylko odczyt. / Search product cards (read-only, max 3 sections).",
      inputSchema: z.object({
        query: z.string().min(1).max(200).describe("Zapytanie"),
        productName: z.string().max(200).optional().describe("Nazwa produktu, aby zawęzić wyszukiwanie"),
      }),
      execute: async ({ query, productName }) => {
        const hits = deps.kb.search(query, productName).slice(0, 3);
        if (hits.length === 0) return { found: false as const };
        return {
          found: true as const,
          hits: hits.map((h) => ({ card_file: h.file, product: h.productName, section: h.title, text: h.text })),
        };
      },
    }),
  };
}

export type CaseTools = ReturnType<typeof createCaseTools>;
