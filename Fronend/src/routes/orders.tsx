import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useAuth } from "@/hooks/use-auth";
import { cancelOrder, getOrders } from "@/lib/shop/api";
import type { Order } from "@/lib/shop/types";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/orders")({ component: OrdersPage });

function OrdersPage() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const router = useRouter();
  const loadOrders = useServerFn(getOrders);
  const cancelOrderFn = useServerFn(cancelOrder);
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (authLoading || !isAuthenticated) return;
    let active = true;
    loadOrders()
      .then((data) => { if (active) setOrders(data); })
      .catch((err) => { if (active) setError(err instanceof Error ? err.message : "دریافت سفارش‌ها ناموفق بود."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [authLoading, isAuthenticated, loadOrders]);

  if (authLoading) return <div className="container-shop py-12">در حال بارگذاری...</div>;
  if (!isAuthenticated) {
    void router.navigate({ to: "/login", search: { redirect: "/orders" } });
    return null;
  }

  const formatPrice = (value: number) => new Intl.NumberFormat("fa-IR").format(value);

  async function handleCancel(orderId: number) {
    if (!window.confirm("از لغو این سفارش مطمئن هستید؟ موجودی محصولات به انبار برمی‌گردد.")) return;
    setCancellingId(orderId);
    setError("");
    try {
      const updated = await cancelOrderFn({ data: { orderId } });
      setOrders((current) => current.map((order) => order.id === orderId ? updated : order));
    } catch (err) {
      setError(err instanceof Error ? err.message : "لغو سفارش ناموفق بود.");
    } finally {
      setCancellingId(null);
    }
  }
  const statusLabels: Record<NonNullable<Order["status"]>, string> = {
    pending: "در انتظار پرداخت",
    confirmed: "تأیید شده",
    processing: "در حال آماده‌سازی",
    partially_shipped: "ارسال جزئی",
    shipped: "ارسال شده",
    delivered: "تحویل شده",
    cancelled: "لغو شده",
  };

  return <div dir="rtl" className="container-shop py-10">
    <h1 className="text-3xl font-bold">سفارش‌های من</h1>
    {loading && <p className="mt-6 text-muted-foreground">در حال دریافت سفارش‌ها...</p>}
    {error && <p role="alert" className="mt-6 rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
    {!loading && !error && orders.length === 0 && <div className="mt-8 rounded-xl border border-border bg-card p-8 text-center">
      <p>هنوز سفارشی ثبت نکرده‌اید.</p>
      <Button className="mt-4" asChild><Link to="/products">مشاهده محصولات</Link></Button>
    </div>}
    <div className="mt-6 space-y-4">
      {orders.map((order) => <article key={order.id} className="rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">سفارش شماره {order.id}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{order.created_at ? new Date(order.created_at).toLocaleDateString("fa-IR") + " · " : ""}{order.address ? order.address.city + "، " + order.address.exact_address : "آدرس ثبت نشده"}</p>
            {order.status === "pending" && !order.is_paid && order.expires_at && <p className="mt-1 text-xs text-muted-foreground">مهلت پرداخت تا {new Date(order.expires_at).toLocaleTimeString("fa-IR", { hour: "2-digit", minute: "2-digit" })}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <span className="rounded-full bg-secondary px-3 py-1 text-sm">{statusLabels[order.status ?? "pending"]}</span>
            <span className={order.is_paid ? "rounded-full bg-primary/10 px-3 py-1 text-sm" : "rounded-full bg-secondary px-3 py-1 text-sm"}>
              {order.is_paid ? "پرداخت شده" : "پرداخت نشده"}
            </span>
          </div>
        </div>
        {!!order.shipments?.length && <div className="mt-4 space-y-2">{order.shipments.map((shipment) => <div key={shipment.id} className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm"><p className="font-semibold text-primary">مرسوله #{shipment.id} · {shipment.status === "delivered" ? "تحویل شده" : shipment.status === "shipped" ? "ارسال شده" : shipment.status === "preparing" ? "در حال آماده‌سازی" : "لغو شده"}</p>{shipment.shipping_carrier && <p className="mt-1 text-muted-foreground">شرکت حمل‌ونقل: {shipment.shipping_carrier}</p>}{shipment.tracking_number && <p className="mt-1">کد رهگیری: <span dir="ltr" className="font-semibold">{shipment.tracking_number}</span></p>}{shipment.shipped_at && <p className="mt-1 text-xs text-muted-foreground">تاریخ ارسال: {new Date(shipment.shipped_at).toLocaleString("fa-IR")}</p>}{shipment.delivered_at && <p className="mt-1 text-xs text-muted-foreground">تاریخ تحویل: {new Date(shipment.delivered_at).toLocaleString("fa-IR")}</p>}<p className="mt-2 text-xs">{shipment.items.map((line) => line.product_name + (line.variant_title ? " (" + line.variant_title + ")" : "") + " × " + line.quantity).join("، ")}</p></div>)}</div>}
        <div className="mt-4 space-y-2">
          {order.items.map((item) => <div key={item.id} className="flex justify-between gap-3 text-sm">
            <span>{item.product.name}{(item.product.variants_count ?? 0) > 1 && (item.variant?.title || item.variant?.attributes.length) ? ` (${item.variant?.title || `${item.variant?.attributes[0]?.title}: ${item.variant?.attributes[0]?.value}`})` : ""} × {item.quantity}{(item.cancelled_quantity ?? 0) > 0 ? ` · لغوشده: ${item.cancelled_quantity}${item.cancellation_reason ? " (" + item.cancellation_reason + ")" : ""}` : ""}</span>
            <span className="whitespace-nowrap">{formatPrice(item.line_total ?? item.price ?? item.product.price * item.quantity)} تومان</span>
          </div>)}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <div className="flex justify-between gap-3 font-bold">
            <span>مبلغ سفارش</span><span>{formatPrice(order.total)} تومان</span>
          </div>
          {order.status === "pending" && !order.is_paid && <Button
            variant="outline"
            size="sm"
            disabled={cancellingId === order.id}
            onClick={() => void handleCancel(order.id)}
          >{cancellingId === order.id ? "در حال لغو..." : "لغو سفارش"}</Button>}
        </div>
      </article>)}
    </div>
  </div>;
}
