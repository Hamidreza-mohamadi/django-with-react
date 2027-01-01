import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Search, ShoppingBag, Users, Wallet, ChevronLeft, ChevronRight, Clock3, Truck, MapPin, Phone } from "lucide-react";
import { getArticleCmsCapabilities, getAdminCustomerInsights, getAdminShipmentQueue, createAdminShipment, cancelAdminOrderItem, updateAdminShipmentStatus } from "@/lib/shop/api";

export const Route = createFileRoute("/_authenticated/admin-customer-insights")({ component: AdminCustomerInsightsPage });

const toman = (value: number) => `${Math.round(value).toLocaleString("fa-IR")} تومان`;
const dateTime = (value: string | null) => value ? new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)) : "—";

function AdminCustomerInsightsPage() {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selectedUser, setSelectedUser] = useState<number | undefined>();
  const [shipmentOrderId, setShipmentOrderId] = useState<number | null>(null);
  const [carrier, setCarrier] = useState("");
  const [tracking, setTracking] = useState("");
  const [shipmentQuantities, setShipmentQuantities] = useState<Record<number, number>>({});
  const [savingShipment, setSavingShipment] = useState(false);
  const [shipmentMessage, setShipmentMessage] = useState("");
  const [orderFilter, setOrderFilter] = useState<"all" | "pending" | "transit" | "notDelivered" | "delivered" | "cancelled" | "unpaid">("pending");
  const capabilities = useQuery({ queryKey: ["cms", "capabilities"], queryFn: () => getArticleCmsCapabilities(), staleTime: 60_000 });
  const query = useQuery({
    queryKey: ["admin-customer-insights", search, page, selectedUser],
    queryFn: () => getAdminCustomerInsights({ data: { search, page, user_id: selectedUser } }),
    enabled: !!capabilities.data?.permissions.manage_roles || !!capabilities.data?.permissions.is_admin,
  });
  const canAccess = !!(capabilities.data?.permissions.manage_roles || capabilities.data?.permissions.is_admin);
  const shipments = useQuery({ queryKey: ["admin-shipment-queue"], queryFn: () => getAdminShipmentQueue(), enabled: canAccess, staleTime: 15_000 });
  const allOrders = shipments.data?.results ?? [];
  const orderCounts = {
    all: allOrders.length,
    pending: allOrders.filter((order) => order.is_paid && !["cancelled", "expired", "delivered"].includes(order.status) && order.items.some((item) => item.remaining > 0)).length,
    transit: allOrders.filter((order) => order.shipments.some((shipment) => shipment.status === "shipped")).length,
    notDelivered: allOrders.filter((order) => order.is_paid && !["cancelled", "expired", "delivered"].includes(order.status)).length,
    delivered: allOrders.filter((order) => order.status === "delivered" || (order.shipments.length > 0 && order.shipments.every((shipment) => shipment.status === "delivered" || shipment.status === "cancelled") && order.items.every((item) => item.remaining === 0))).length,
    cancelled: allOrders.filter((order) => order.status === "cancelled" || order.status === "expired").length,
    unpaid: allOrders.filter((order) => !order.is_paid && !["cancelled", "expired"].includes(order.status)).length,
  };
  const visibleOrders = allOrders.filter((order) => {
    if (orderFilter === "all") return true;
    if (orderFilter === "pending") return order.is_paid && !["cancelled", "expired", "delivered"].includes(order.status) && order.items.some((item) => item.remaining > 0);
    if (orderFilter === "transit") return order.shipments.some((shipment) => shipment.status === "shipped");
    if (orderFilter === "notDelivered") return order.is_paid && !["cancelled", "expired", "delivered"].includes(order.status);
    if (orderFilter === "delivered") return order.status === "delivered" || (order.shipments.length > 0 && order.shipments.every((shipment) => shipment.status === "delivered" || shipment.status === "cancelled") && order.items.every((item) => item.remaining === 0));
    if (orderFilter === "cancelled") return order.status === "cancelled" || order.status === "expired";
    return !order.is_paid && !["cancelled", "expired"].includes(order.status);
  });
  const submitShipment = async (orderId: number) => {
    setSavingShipment(true); setShipmentMessage("");
    try {
      const order = shipments.data?.results.find((row) => row.id === orderId);
      const items = (order?.items ?? []).map((item) => ({ order_item_id: item.id, quantity: shipmentQuantities[item.id] ?? 0 })).filter((item) => item.quantity > 0);
      if (!items.length) throw new Error("تعداد حداقل یک کالا را برای این مرسوله وارد کنید.");
      await createAdminShipment({ data: { orderId, shipping_carrier: carrier, tracking_number: tracking, items } });
      setShipmentOrderId(null); setCarrier(""); setTracking(""); setShipmentQuantities({}); setShipmentMessage("مرسوله ثبت شد و وضعیت سفارش مشتری به‌روزرسانی شد.");
      await shipments.refetch();
    } catch (error) { setShipmentMessage(error instanceof Error ? error.message : "ثبت اطلاعات ارسال ناموفق بود."); }
    finally { setSavingShipment(false); }
  };
  if (capabilities.isLoading || query.isLoading) return <main dir="rtl" className="mx-auto max-w-7xl p-8 text-sm text-muted-foreground">در حال دریافت آمار مشتریان…</main>;
  if (!canAccess) return <main dir="rtl" className="mx-auto max-w-3xl p-8 text-sm">شما اجازه مشاهده آمار مشتریان را ندارید.</main>;
  if (query.isError || !query.data) return <main dir="rtl" className="mx-auto max-w-7xl p-8"><div className="rounded-xl border border-destructive/30 p-4 text-sm">{query.error instanceof Error ? query.error.message : "دریافت اطلاعات ناموفق بود."}<button className="mr-3 text-primary" onClick={() => query.refetch()}>تلاش مجدد</button></div></main>;
  const data = query.data;
  return <main dir="rtl" className="min-h-screen bg-muted/30"><div className="mx-auto max-w-[1600px] px-3 py-6 sm:px-5 lg:px-7">
    <Link to="/admin-users" className="mb-5 inline-flex items-center gap-2 text-xs text-muted-foreground hover:text-primary"><ArrowRight className="h-3.5 w-3.5" />بازگشت به مدیریت کاربران</Link>
    <header className="mb-6"><div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground"><ShoppingBag className="h-4 w-4" />مدیریت مشتریان فروشگاه</div><h1 className="text-2xl font-bold">سفارش‌ها و ارزش مشتری</h1><p className="mt-2 text-sm text-muted-foreground">ارزش خرید بر اساس سفارش‌های پرداخت‌شده محاسبه می‌شود؛ سفارش‌های پرداخت‌نشده در مجموع خرید لحاظ نمی‌شوند.</p></header>
    <section className="mb-5 overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-4">
        <div><h2 className="flex items-center gap-2 font-bold"><Truck className="h-5 w-5 text-primary" /> مدیریت سفارش‌ها</h2><p className="mt-1 text-xs text-muted-foreground">با انتخاب هر دسته، سفارش‌های همان وضعیت نمایش داده می‌شوند. برای هر بسته می‌توانی اقلام و تعدادشان را جداگانه ثبت کنی.</p></div>
        <span className="rounded-full bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-700">{orderCounts.pending.toLocaleString("fa-IR")} سفارش منتظر ارسال</span>
      </div>
      {shipmentMessage && <p role="status" className="border-b border-border px-4 py-3 text-xs text-primary">{shipmentMessage}</p>}
      <div className="flex flex-wrap gap-2 border-b border-border px-4 py-3">
        {([{id:"pending",label:"منتظر ارسال",count:orderCounts.pending},{id:"transit",label:"منتظر تحویل",count:orderCounts.transit},{id:"notDelivered",label:"تحویل‌نشده",count:orderCounts.notDelivered},{id:"delivered",label:"تحویل‌شده",count:orderCounts.delivered},{id:"cancelled",label:"لغوشده",count:orderCounts.cancelled},{id:"unpaid",label:"پرداخت‌نشده",count:orderCounts.unpaid},{id:"all",label:"همه سفارش‌ها",count:orderCounts.all}] as const).map((tab) => <button key={tab.id} onClick={() => { setOrderFilter(tab.id); setShipmentOrderId(null); }} className={orderFilter === tab.id ? "rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground" : "rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground hover:bg-muted"}>{tab.label} <span className="mr-1 tabular-nums">{tab.count.toLocaleString("fa-IR")}</span>{tab.id === "pending" && tab.count > 0 && <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-amber-400 align-middle" />}</button>)}
      </div>
      {shipments.isLoading ? <p className="p-5 text-sm text-muted-foreground">در حال دریافت سفارش‌های آماده ارسال…</p> : shipments.isError ? <div className="p-5 text-sm text-destructive">{shipments.error instanceof Error ? shipments.error.message : "دریافت سفارش‌ها ناموفق بود."}<button className="mr-3 text-primary" onClick={() => shipments.refetch()}>تلاش مجدد</button></div> : visibleOrders.length ? <div className="divide-y divide-border">{visibleOrders.map((order) => <article key={order.id} className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><p className="font-bold">سفارش #{order.id.toLocaleString("fa-IR")} <span className="mr-2 rounded-full bg-amber-500/10 px-2 py-1 text-[11px] font-medium text-amber-700">{order.status_label}</span></p>
            <p className="mt-1 text-xs text-muted-foreground">{order.customer.name} · ثبت {dateTime(order.created_at)} · {toman(order.total)}</p>
            <p className="mt-2 text-xs"><Phone className="ml-1 inline h-3 w-3" />{order.customer.phone || "شماره تماس ثبت نشده"}</p>
            {order.address && <p className="mt-1 max-w-3xl text-xs leading-6 text-muted-foreground"><MapPin className="ml-1 inline h-3 w-3" />{[order.address.province, order.address.city, order.address.exact_address, "کدپستی: " + order.address.postal_code].filter(Boolean).join("، ")}</p>}
            <div className="mt-3 space-y-1.5 text-xs text-muted-foreground">{order.items.map((item) => <div key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1"><span>{item.name}{item.variant ? " (" + item.variant + ")" : ""} · سفارش {item.ordered} · ارسال {item.shipped} · لغو {item.cancelled} · باقی‌مانده {item.remaining}</span>{item.remaining > 0 && <button className="text-destructive underline" onClick={async () => { const quantityText = window.prompt("چه تعداد از این کالا لغو شود؟", String(item.remaining)); const quantity = Number(quantityText); if (!quantityText || !Number.isInteger(quantity) || quantity < 1 || quantity > item.remaining) return; const reason = window.prompt("دلیل لغو را وارد کنید:"); if (!reason?.trim()) return; if (!window.confirm(`آیا از لغو ${quantity.toLocaleString("fa-IR")} عدد از «${item.name}» مطمئن هستید؟ این عملیات تعداد قابل ارسال را کاهش می‌دهد.`)) return; try { await cancelAdminOrderItem({ data: { orderItemId: item.id, quantity, reason } }); await shipments.refetch(); } catch (error) { setShipmentMessage(error instanceof Error ? error.message : "لغو کالا ناموفق بود."); } }}>لغو باقی‌مانده</button>}</div>)}</div>
            {order.shipments.length > 0 && <div className="mt-3 space-y-2">{order.shipments.map((shipment) => <div key={shipment.id} className="rounded-lg border border-border p-2 text-xs"><div className="flex flex-wrap justify-between gap-2"><span className="font-semibold">مرسوله #{shipment.id} · {shipment.status_label}</span>{shipment.status === "shipped" && <button className="text-primary underline" onClick={async () => { if (!window.confirm(`آیا تحویل مرسوله شماره ${shipment.id} را تأیید می‌کنید؟`)) return; try { await updateAdminShipmentStatus({ data: { shipmentId: shipment.id, status: "delivered" } }); await shipments.refetch(); } catch (error) { setShipmentMessage(error instanceof Error ? error.message : "ثبت تحویل ناموفق بود."); } }}>ثبت تحویل</button>}</div><p className="mt-1 text-muted-foreground">{shipment.shipping_carrier} {shipment.tracking_number ? "· " + shipment.tracking_number : ""}</p><p className="mt-1">{shipment.items.map((line) => line.name + " × " + line.quantity).join("، ")}</p></div>)}</div>}
          </div>
          {order.items.some((item) => item.remaining > 0) && <button onClick={() => { setShipmentOrderId(shipmentOrderId === order.id ? null : order.id); setCarrier(""); setTracking(""); setShipmentQuantities(Object.fromEntries(order.items.filter((item) => item.remaining > 0).map((item) => [item.id, item.remaining]))); }} className="shrink-0 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground">{shipmentOrderId === order.id ? "بستن فرم" : "افزودن مرسوله"}</button>}
        </div>
        {shipmentOrderId === order.id && <div className="mt-4 space-y-3 rounded-xl bg-muted/40 p-3">
          <p className="text-xs font-semibold">تعداد هر کالا در این بسته را مشخص کن؛ می‌توانی باقی‌مانده را در بسته دیگری بفرستی.</p>
          {order.items.filter((item) => item.remaining > 0).map((item) => <label key={item.id} className="flex items-center justify-between gap-3 text-xs"><span>{item.name} · حداکثر {item.remaining}</span><input type="number" min="0" max={item.remaining} value={shipmentQuantities[item.id] ?? item.remaining} onChange={(event) => setShipmentQuantities((current) => ({ ...current, [item.id]: Math.min(item.remaining, Math.max(0, Number(event.target.value))) }))} className="w-20 rounded-lg border border-border bg-background px-2 py-1.5 text-center" /></label>)}
          <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs">شرکت حمل‌ونقل<input value={carrier} onChange={(e) => setCarrier(e.target.value)} placeholder="مثلاً پست، تیپاکس…" className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" /></label><label className="text-xs">کد رهگیری<input value={tracking} onChange={(e) => setTracking(e.target.value)} placeholder="کد رهگیری مرسوله" className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" /></label></div>
          <button disabled={savingShipment || (!carrier.trim() && !tracking.trim())} onClick={() => void submitShipment(order.id)} className="w-full rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">{savingShipment ? "در حال ثبت…" : "ثبت مرسوله و ارسال"}</button>
        </div>}
      </article>)}</div> : <p className="p-6 text-center text-sm text-muted-foreground">سفارشی در این دسته وجود ندارد.</p>}
    </section>
    <section className="mb-5 grid gap-3 sm:grid-cols-3">
      <div className="rounded-2xl border border-border bg-card p-4"><div className="flex items-center gap-2 text-xs text-muted-foreground"><Users className="h-4 w-4" />مشتریان دارای خرید موفق</div><p className="mt-3 text-xl font-bold tabular-nums">{data.stats.customer_count.toLocaleString("fa-IR")}</p></div>
      <div className="rounded-2xl border border-border bg-card p-4"><div className="flex items-center gap-2 text-xs text-muted-foreground"><ShoppingBag className="h-4 w-4" />سفارش‌های پرداخت‌شده</div><p className="mt-3 text-xl font-bold tabular-nums">{data.stats.paid_order_count.toLocaleString("fa-IR")}</p></div>
      <div className="rounded-2xl border border-border bg-card p-4"><div className="flex items-center gap-2 text-xs text-muted-foreground"><Wallet className="h-4 w-4" />مجموع فروش ثبت‌شده</div><p className="mt-3 text-xl font-bold tabular-nums">{toman(data.stats.paid_revenue)}</p></div>
    </section>
    <section className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4"><h2 className="font-bold">مشتریان و ارزش خرید</h2><label className="relative w-full sm:max-w-sm"><Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); setSelectedUser(undefined); }} placeholder="جستجوی نام، ایمیل یا نام کاربری" className="w-full rounded-lg border border-border bg-background py-2.5 pr-9 pl-3 text-xs outline-none focus:border-primary" /></label></div>
      <div className="overflow-x-auto"><table className="w-full min-w-[800px] text-right text-sm"><thead className="bg-muted/50 text-xs text-muted-foreground"><tr><th className="px-4 py-3">مشتری</th><th className="px-4 py-3">تعداد خرید موفق</th><th className="px-4 py-3">مجموع مبلغ خرید</th><th className="px-4 py-3">آخرین خرید</th><th className="px-4 py-3">جزئیات</th></tr></thead><tbody className="divide-y divide-border">{data.results.map((customer) => <tr key={customer.id} className={selectedUser === customer.id ? "bg-primary/5" : "hover:bg-muted/30"}><td className="px-4 py-3"><Link to="/admin-users/$userId" params={{ userId: String(customer.id) }} className="font-semibold hover:text-primary">{customer.full_name || customer.username}</Link><span className="mt-1 block text-xs text-muted-foreground" dir="ltr">{customer.email || customer.username}</span></td><td className="px-4 py-3 tabular-nums">{customer.paid_order_count.toLocaleString("fa-IR")}</td><td className="px-4 py-3 font-semibold tabular-nums">{toman(customer.total_spent)}</td><td className="px-4 py-3 text-xs text-muted-foreground">{dateTime(customer.last_paid_order)}</td><td className="px-4 py-3"><button onClick={() => setSelectedUser(selectedUser === customer.id ? undefined : customer.id)} className="rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-muted">{selectedUser === customer.id ? "بستن سفارش‌ها" : "مشاهده سفارش‌ها"}</button></td></tr>)}</tbody></table></div>
      {!data.results.length && <p className="p-8 text-center text-sm text-muted-foreground">مشتری دارای خرید موفق پیدا نشد.</p>}
      <div className="flex items-center justify-between border-t border-border p-3 text-xs text-muted-foreground"><span>تعداد مشتریان: {data.count.toLocaleString("fa-IR")}</span><div className="flex gap-2"><button disabled={!data.previous} onClick={() => setPage((p) => Math.max(1, p - 1))} className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 disabled:opacity-40"><ChevronRight className="h-3.5 w-3.5" />قبلی</button><span className="px-2 py-2">صفحه {data.page.toLocaleString("fa-IR")}</span><button disabled={!data.next} onClick={() => setPage((p) => p + 1)} className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 disabled:opacity-40">بعدی<ChevronLeft className="h-3.5 w-3.5" /></button></div></div>
    </section>
    {selectedUser && <section className="mt-5 overflow-hidden rounded-2xl border border-border bg-card"><div className="border-b border-border p-4"><h2 className="font-bold">تاریخچه سفارش‌های مشتری</h2><p className="mt-1 text-xs text-muted-foreground">سفارش‌های پرداخت‌شده و پرداخت‌نشده این مشتری</p></div>{data.orders.length ? <div className="divide-y divide-border">{data.orders.map((order) => <div key={order.id} className="flex flex-wrap items-center justify-between gap-3 p-4"><div><p className="font-semibold">سفارش #{order.id.toLocaleString("fa-IR")} <span className="mr-2 rounded-full bg-muted px-2 py-1 text-xs font-normal">{order.status_label}</span></p><p className="mt-1 text-xs text-muted-foreground"><Clock3 className="ml-1 inline h-3 w-3" />{dateTime(order.created_at)} · {order.items_count.toLocaleString("fa-IR")} عدد کالا</p></div><div className="text-left"><p className="font-bold tabular-nums">{toman(order.total)}</p><p className="mt-1 text-xs text-muted-foreground">{order.is_paid ? "پرداخت شده" : "پرداخت نشده"}{order.pay_date ? ` · ${new Intl.DateTimeFormat("fa-IR").format(new Date(order.pay_date))}` : ""}</p></div></div>)}</div> : <p className="p-5 text-sm text-muted-foreground">سفارشی برای این مشتری ثبت نشده است.</p>}</section>}
  </div></main>;
}
