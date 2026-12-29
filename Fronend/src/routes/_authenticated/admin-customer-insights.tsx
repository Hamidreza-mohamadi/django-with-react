import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Search, ShoppingBag, Users, Wallet, ChevronLeft, ChevronRight, Clock3 } from "lucide-react";
import { getArticleCmsCapabilities, getAdminCustomerInsights } from "@/lib/shop/api";

export const Route = createFileRoute("/_authenticated/admin-customer-insights")({ component: AdminCustomerInsightsPage });

const toman = (value: number) => `${Math.round(value).toLocaleString("fa-IR")} تومان`;
const dateTime = (value: string | null) => value ? new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)) : "—";

function AdminCustomerInsightsPage() {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [selectedUser, setSelectedUser] = useState<number | undefined>();
  const capabilities = useQuery({ queryKey: ["cms", "capabilities"], queryFn: () => getArticleCmsCapabilities(), staleTime: 60_000 });
  const query = useQuery({
    queryKey: ["admin-customer-insights", search, page, selectedUser],
    queryFn: () => getAdminCustomerInsights({ data: { search, page, user_id: selectedUser } }),
    enabled: !!capabilities.data?.permissions.manage_roles || !!capabilities.data?.permissions.is_admin,
  });
  const canAccess = !!(capabilities.data?.permissions.manage_roles || capabilities.data?.permissions.is_admin);
  if (capabilities.isLoading || query.isLoading) return <main dir="rtl" className="mx-auto max-w-7xl p-8 text-sm text-muted-foreground">در حال دریافت آمار مشتریان…</main>;
  if (!canAccess) return <main dir="rtl" className="mx-auto max-w-3xl p-8 text-sm">شما اجازه مشاهده آمار مشتریان را ندارید.</main>;
  if (query.isError || !query.data) return <main dir="rtl" className="mx-auto max-w-7xl p-8"><div className="rounded-xl border border-destructive/30 p-4 text-sm">{query.error instanceof Error ? query.error.message : "دریافت اطلاعات ناموفق بود."}<button className="mr-3 text-primary" onClick={() => query.refetch()}>تلاش مجدد</button></div></main>;
  const data = query.data;
  return <main dir="rtl" className="min-h-screen bg-muted/30"><div className="mx-auto max-w-[1600px] px-3 py-6 sm:px-5 lg:px-7">
    <Link to="/admin-users" className="mb-5 inline-flex items-center gap-2 text-xs text-muted-foreground hover:text-primary"><ArrowRight className="h-3.5 w-3.5" />بازگشت به مدیریت کاربران</Link>
    <header className="mb-6"><div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground"><ShoppingBag className="h-4 w-4" />مدیریت مشتریان فروشگاه</div><h1 className="text-2xl font-bold">سفارش‌ها و ارزش مشتری</h1><p className="mt-2 text-sm text-muted-foreground">ارزش خرید بر اساس سفارش‌های پرداخت‌شده محاسبه می‌شود؛ سفارش‌های پرداخت‌نشده در مجموع خرید لحاظ نمی‌شوند.</p></header>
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
