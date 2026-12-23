import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Check, ChevronLeft, ChevronRight, Clock3, MessageSquare, Search, Star, Trash2, X, Package, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getManagedProductComments, moderateProductComment, deleteManagedProductComment } from "@/lib/shop/api";
import type { ManagedProductComment } from "@/lib/shop/api";

export const Route = createFileRoute("/_authenticated/admin-product-comments")({ component: AdminProductCommentsPage });

const formatDate = (value: string) => new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
const formatNumber = (value: number) => new Intl.NumberFormat("fa-IR").format(value);
const fullName = (user: ManagedProductComment["user"]) => [user.first_name, user.last_name].filter(Boolean).join(" ") || user.username;

function AdminProductCommentsPage() {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<"all" | "pending" | "approved" | "replies" | "top">("all");
  const [search, setSearch] = useState("");
  const [product, setProduct] = useState("");
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["cms", "product-comments", { status, search, product, page }],
    queryFn: () => getManagedProductComments({ data: { status, search: search.trim(), product: product ? Number(product) : undefined, page } }),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["cms", "product-comments"] });
  const moderate = useMutation({
    mutationFn: ({ commentId, is_approved }: { commentId: number; is_approved: boolean }) => moderateProductComment({ data: { commentId, is_approved } }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (commentId: number) => deleteManagedProductComment({ data: { commentId } }),
    onSuccess: refresh,
  });
  const data = query.data;
  const pages = Math.max(1, Math.ceil((data?.count ?? 0) / 20));
  const busy = moderate.isPending || remove.isPending;

  return (
    <main dir="rtl" className="min-h-screen bg-background">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">مدیریت نظرات محصولات</h1>
            <p className="mt-2 text-sm text-muted-foreground">بررسی، تأیید و مدیریت نظرها و امتیازهای ثبت‌شده برای محصولات فروشگاه.</p>
          </div>
          <div className="rounded-lg border border-border bg-card px-4 py-2 text-sm text-muted-foreground">کل نظرات: <strong className="text-foreground">{formatNumber(data?.count ?? 0)}</strong></div>
        </header>

        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {([
            ["total", "همه نظرات", MessageSquare, "text-foreground"],
            ["pending", "در انتظار بررسی", Clock3, "text-amber-600"],
            ["approved", "تأییدشده", Check, "text-emerald-600"],
            ["rated", "دارای امتیاز", Star, "text-amber-500"],
          ] as const).map(([key, label, Icon, color]) => (
            <div key={key} className="rounded-xl border border-border bg-card p-4">
              <div className="flex items-center justify-between text-sm text-muted-foreground"><span>{label}</span><Icon className={`h-4 w-4 ${color}`} /></div>
              <p className="mt-2 text-2xl font-bold tabular-nums">{formatNumber(data?.stats[key] ?? 0)}</p>
            </div>
          ))}
        </div>

        <section className="mt-6 rounded-xl border border-border bg-card p-4">
          <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_240px]">
            <div className="relative">
              <Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="جست‌وجوی متن نظر، نام کاربر یا محصول..." className="w-full rounded-lg border border-input bg-background py-2.5 pr-9 pl-3 text-sm outline-none focus:ring-1 focus:ring-ring" />
            </div>
            <select value={product} onChange={(e) => { setProduct(e.target.value); setPage(1); }} className="rounded-lg border border-input bg-background px-3 py-2.5 text-sm">
              <option value="">همه محصولات</option>
              {data?.products.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {([
              ["all", "همه"],
              ["pending", "در انتظار بررسی"],
              ["approved", "تأییدشده"],
              ["top", "نظرات اصلی"],
              ["replies", "پاسخ‌ها"],
            ] as const).map(([value, label]) => (
              <button key={value} onClick={() => { setStatus(value); setPage(1); }} className={`rounded-lg px-3 py-2 text-sm transition ${status === value ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground"}`}>{label}</button>
            ))}
          </div>
        </section>

        {(moderate.isError || remove.isError) && <p role="alert" className="mt-4 rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{(moderate.error ?? remove.error) instanceof Error ? (moderate.error ?? remove.error)?.message : "عملیات انجام نشد."}</p>}

        <div className="mt-5 space-y-3">
          {query.isLoading ? <p className="py-12 text-center text-sm text-muted-foreground">در حال بارگذاری نظرات...</p>
            : query.isError ? <p role="alert" className="py-12 text-center text-sm text-destructive">بارگذاری نظرات ناموفق بود.</p>
            : data?.results.length ? data.results.map((comment) => (
              <article key={comment.id} className="rounded-xl border border-border bg-card p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"><UserRound className="h-5 w-5" /></span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-sm">{fullName(comment.user)}</strong>
                        <span className="text-xs text-muted-foreground">@{comment.user.username}</span>
                        <span className={`rounded-full px-2 py-1 text-[11px] ${comment.is_approved ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>{comment.is_approved ? "تأییدشده" : "در انتظار بررسی"}</span>
                        {comment.parent && <span className="rounded-full bg-muted px-2 py-1 text-[11px] text-muted-foreground">پاسخ به نظر #{formatNumber(comment.parent)}</span>}
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">{formatDate(comment.create_date)}</p>
                    </div>
                  </div>
                  {comment.rate != null && <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-sm font-semibold text-amber-700"><Star className="h-4 w-4 fill-current" /> {formatNumber(comment.rate)} از ۵</span>}
                </div>

                {comment.parent_text && <div className="mr-3 mt-4 border-r-2 border-border pr-3 text-xs leading-6 text-muted-foreground">نظر والد ({comment.parent_user || "کاربر"}): {comment.parent_text}</div>}
                <p className="mt-4 whitespace-pre-wrap text-sm leading-7">{comment.text}</p>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                  <span className="inline-flex items-center gap-2 text-xs text-muted-foreground"><Package className="h-4 w-4" /> {comment.product.title}</span>
                  <div className="flex flex-wrap gap-2">
                    {comment.is_approved
                      ? <Button size="sm" variant="outline" disabled={busy} onClick={() => moderate.mutate({ commentId: comment.id, is_approved: false })}><X className="ml-1 h-4 w-4" /> لغو تأیید</Button>
                      : <Button size="sm" disabled={busy} onClick={() => moderate.mutate({ commentId: comment.id, is_approved: true })}><Check className="ml-1 h-4 w-4" /> تأیید نظر</Button>}
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => { if (window.confirm("این نظر و پاسخ‌های وابسته به آن حذف می‌شوند. ادامه می‌دهید؟")) remove.mutate(comment.id); }}><Trash2 className="ml-1 h-4 w-4 text-destructive" /> حذف</Button>
                  </div>
                </div>
              </article>
            )) : <div className="rounded-xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">نظری با این فیلترها پیدا نشد.</div>}
        </div>

        <footer className="mt-6 flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">صفحه {formatNumber(page)} از {formatNumber(pages)} · {formatNumber(data?.count ?? 0)} نظر</p>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={page <= 1 || query.isFetching} onClick={() => setPage((p) => p - 1)}><ChevronRight className="ml-1 h-4 w-4" /> قبلی</Button>
            <Button size="sm" variant="outline" disabled={page >= pages || query.isFetching} onClick={() => setPage((p) => p + 1)}>بعدی <ChevronLeft className="mr-1 h-4 w-4" /></Button>
          </div>
        </footer>
      </div>
    </main>
  );
}
