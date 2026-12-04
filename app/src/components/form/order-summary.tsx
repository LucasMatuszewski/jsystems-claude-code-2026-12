import { CASE_TYPE_LABELS, ORDER_STATUS_LABELS, REASON_CATEGORY_LABELS } from "@/lib/labels";
import type { CaseType, OrderStatus, ReasonCategory } from "@/lib/schemas/enums";

export type OrderItem = { productId: number; name: string; category: string; quantity: number };
export type OrderInfo = {
  order: { id: number; status: OrderStatus; orderDate: string; customerId: number };
  items: OrderItem[];
  history: {
    count: number;
    recent: { date: string; productName: string; type: CaseType; reasonCategory: ReasonCategory }[];
  };
};

export function OrderSummary({ info }: { info: OrderInfo }) {
  const { order, items, history } = info;
  return (
    <section aria-label="Podsumowanie zamówienia" className="flex flex-col gap-2 rounded-xl bg-surface-light p-4 text-sm">
      <p className="font-semibold text-black">
        Zamówienie nr {order.id} · {ORDER_STATUS_LABELS[order.status]} · {order.orderDate}
      </p>
      <ul className="list-disc pl-5">
        {items.map((i) => (
          <li key={i.productId}>
            {i.name} (szt. {i.quantity})
          </li>
        ))}
      </ul>
      <p>
        Wcześniejsze reklamacje i zwroty klienta: <strong>{history.count}</strong>
      </p>
      {history.recent.length > 0 && (
        <ul className="list-disc pl-5 text-muted-foreground">
          {history.recent.map((h, i) => (
            <li key={i}>
              {h.date} · {CASE_TYPE_LABELS[h.type]} · {h.productName} · {REASON_CATEGORY_LABELS[h.reasonCategory]}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
