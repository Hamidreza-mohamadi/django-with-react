import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Archive, Box, CheckCircle2, ChevronLeft, ChevronRight, CircleX, Eye, Package, Pencil, Plus, Search } from "lucide-react";
import { getManagedProducts } from "@/lib/shop/api";\nimport { Link } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/admin-products")({
  component: AdminProductsPage,
});

type ProductStatus = "all" | "active" | "inactive" | "low_stock" | "out_of_stock";

const tabs: { value: ProductStatus; label: string }[] = [
  { value: "all", label: "همه محصولات" },
  { value: "active", label: "فعال" },
  { value: "inactive", label: "غیرفعال" },
  { value: "low_stock", label: "کم‌موجود" },
  { value: "out_of_stock", label: "ناموجود" },
];

const formatPrice = (value: number | null) =>
  value === null ? "—" : new Intl.NumberFormat("fa-IR").format(value) + " تومان";
const formatDate = (value: string) =>
  new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium" }).format(new Date(value));

function Metric({ label, value, icon: Icon, tone }: { label: string; value: number; icon: typeof Package; tone: string }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
        {label}
        <span className={`rounded-xl p-2 ${tone}`}><Icon className="h-4 w-4" /></span>
      </div>
      <div className="mt-3 text-2xl font-bold tabular-nums">{new Intl.NumberFormat("fa-IR").format(value)}</div>
    </div>
  );
}

function AdminProductsPage() {
  const [status, setStatus] = useState<ProductStatus>("all");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [ordering, setOrdering] = useState("-created_date");
  const [category, setCategory] = useState("");
  const [brand, setBrand] = useState("");
  const products = useQuery({
    queryKey: ["product-admin", { status, search, page, ordering, category, brand }],
    queryFn: () => getManagedProducts({ data: { status, search, page, page_size: 12, ordering, category, brand } }),
    placeholderData: (previous) => previous,
  });

  const data = products.data;
  const totalPages = Math.max(1, Math.ceil((data?.count ?? 0) / 12));
  const stats = data?.stats;

  function applySearch() {
    setSearch(searchInput.trim());
    setPage(1);
  }

  return (
    <main dir="rtl" className="min-h-screen bg-muted/30">
      <div className="mx-auto max-w-[1500px] px-4 py-7 sm:px-6 lg:px-8">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="rounded-2xl bg-primary/10 p-3 text-primary"><Package className="h-6 w-6" /></span>
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight">مدیریت محصولات</h1>
              <p className="mt-1 text-sm text-muted-foreground">فهرست و وضعیت محصولات فروشگاه</p>
            </div>
          </div>
          <button type="button" disabled title="افزودن و ویرایش محصول در مرحله بعد پیاده‌سازی می‌شود" className="inline-flex cursor-not-allowed items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground opacity-60">
            <Plus className="h-4 w-4" /> افزودن محصول
          </button>
        </header>

        <nav className="mb-5 flex flex-wrap gap-2" aria-label="فیلتر وضعیت محصولات">
          {tabs.map((tab) => (
            <button key={tab.value} type="button" onClick={() => { setStatus(tab.value); setPage(1); }}
              className={`rounded-xl border px-4 py-2 text-sm font-medium transition-colors ${status === tab.value ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground"}`}>
              {tab.label}
            </button>
          ))}
        </nav>

        <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <Metric label="کل محصولات" value={stats?.total ?? 0} icon={Box} tone="bg-primary/10 text-primary" />
          <Metric label="فعال" value={stats?.active ?? 0} icon={CheckCircle2} tone="bg-emerald-500/10 text-emerald-600" />
          <Metric label="غیرفعال" value={stats?.inactive ?? 0} icon={Archive} tone="bg-muted text-muted-foreground" />
          <Metric label="کم‌موجود" value={stats?.low_stock ?? 0} icon={AlertTriangle} tone="bg-amber-500/10 text-amber-600" />
          <Metric label="ناموجود" value={stats?.out_of_stock ?? 0} icon={CircleX} tone="bg-destructive/10 text-destructive" />
        </div>

        <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
          <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
            <form className="flex min-w-0 flex-1 gap-2" onSubmit={(event) => { event.preventDefault(); applySearch(); }}>
              <div className="relative min-w-0 flex-1 sm:max-w-md">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="جست‌وجوی نام محصول، آدرس یا SKU" className="h-10 w-full rounded-xl border border-input bg-background pr-9 pl-3 text-sm outline-none focus:ring-2 focus:ring-primary/20" />
              </div>
              <button type="submit" className="rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground">جست‌وجو</button>
            </form>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              مرتب‌سازی
              <select value={ordering} onChange={(event) => { setOrdering(event.target.value); setPage(1); }} className="h-10 rounded-xl border border-input bg-background px-3 text-foreground">
                <option value="-created_date">جدیدترین</option>
                <option value="created_date">قدیمی‌ترین</option>
                <option value="title">نام: صعودی</option>
                <option value="-title">نام: نزولی</option>
                <option value="-price">گران‌ترین</option>
                <option value="price">ارزان‌ترین</option>
                <option value="-sales">پرفروش‌ترین</option>
                <option value="-views">پربازدیدترین</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              دسته‌بندی
              <select value={category} onChange={(event) => { setCategory(event.target.value); setPage(1); }} className="h-10 max-w-40 rounded-xl border border-input bg-background px-3 text-foreground">
                <option value="">همه دسته‌ها</option>
                {(data?.categories ?? []).map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              برند
              <select value={brand} onChange={(event) => { setBrand(event.target.value); setPage(1); }} className="h-10 max-w-40 rounded-xl border border-input bg-background px-3 text-foreground">
                <option value="">همه برندها</option>
                {(data?.brands ?? []).map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
              </select>
            </label>
          </div>

          {products.isError ? (
            <div role="alert" className="p-10 text-center text-sm text-destructive">
              دریافت محصولات ناموفق بود: {products.error.message}
              <button onClick={() => void products.refetch()} className="mr-3 underline">تلاش دوباره</button>
            </div>
          ) : products.isLoading ? (
            <div className="p-12 text-center text-sm text-muted-foreground">در حال دریافت محصولات…</div>
          ) : data?.results.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-right text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">محصول</th>
                    <th className="px-4 py-3 font-medium">دسته‌بندی</th>
                    <th className="px-4 py-3 font-medium">قیمت از</th>
                    <th className="px-4 py-3 font-medium">موجودی</th>
                    <th className="px-4 py-3 font-medium">تنوع</th>
                    <th className="px-4 py-3 font-medium">وضعیت</th>
                    <th className="px-4 py-3 font-medium">تاریخ ثبت</th>
                    <th className="px-4 py-3 font-medium">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.results.map((product) => (
                    <tr key={product.id} className="transition-colors hover:bg-muted/30">
                      <td className="px-4 py-3">
                        <div className="flex min-w-0 items-center gap-3">
                          {product.image ? <img src={product.image} alt="" className="h-12 w-12 shrink-0 rounded-xl border border-border object-cover" /> : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground"><Package className="h-5 w-5" /></span>}
                          <div className="min-w-0">
                            <p className="max-w-[280px] truncate font-semibold">{product.title}</p>
                            <p className="mt-1 text-xs text-muted-foreground">{product.brand || "بدون برند"}{product.sku ? ` · ${product.sku}` : product.variants_count > 1 ? ` · ${product.variants_count} تنوع` : ""}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{product.categories.map((item) => item.title).join("، ") || "—"}</td>
                      <td className="whitespace-nowrap px-4 py-3 font-medium">{formatPrice(product.price)}</td>
                      <td className="px-4 py-3"><span className={product.stock <= 5 ? "font-semibold text-amber-600" : ""}>{new Intl.NumberFormat("fa-IR").format(product.stock)}</span></td>
                      <td className="px-4 py-3">{new Intl.NumberFormat("fa-IR").format(product.variants_count)}</td>
                      <td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${product.is_active ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground"}`}>{product.is_active ? "فعال" : "غیرفعال"}</span></td>
                      <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{formatDate(product.created_date)}</td>
                      <td className="px-4 py-3"><div className="flex items-center gap-1.5"><a href={`/products/${product.slug}`} target="_blank" rel="noreferrer" title="مشاهده محصول در فروشگاه" aria-label="مشاهده محصول" className="rounded-lg p-2 text-muted-foreground hover:bg-primary/10 hover:text-primary"><Eye className="h-4 w-4" /></a><Link to="/admin-product-editor/$productId" params={{ productId: String(product.id) }} title="ویرایش محصول" aria-label="ویرایش محصول" className="rounded-lg p-2 text-muted-foreground hover:bg-primary/10 hover:text-primary"><Pencil className="h-4 w-4" /></Link></div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-12 text-center text-sm text-muted-foreground">محصولی با این شرایط پیدا نشد.</div>
          )}

          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3">
            <span className="text-xs text-muted-foreground">{new Intl.NumberFormat("fa-IR").format(data?.count ?? 0)} محصول</span>
            <div className="flex items-center gap-2">
              <button type="button" disabled={page <= 1 || products.isFetching} onClick={() => setPage((value) => Math.max(1, value - 1))} aria-label="صفحه قبل" className="rounded-lg border border-border p-2 disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
              <span className="min-w-20 text-center text-xs tabular-nums text-muted-foreground">صفحه {new Intl.NumberFormat("fa-IR").format(page)} از {new Intl.NumberFormat("fa-IR").format(totalPages)}</span>
              <button type="button" disabled={page >= totalPages || products.isFetching} onClick={() => setPage((value) => Math.min(totalPages, value + 1))} aria-label="صفحه بعد" className="rounded-lg border border-border p-2 disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
            </div>
          </footer>
        </section>
      </div>
    </main>
  );
}
