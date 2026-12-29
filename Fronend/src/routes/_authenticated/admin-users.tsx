import { useState } from "react";
import { createFileRoute, Link, Outlet, useLocation } from "@tanstack/react-router";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ArrowRight, Search, Shield, UserRound, ChevronDown, RefreshCw, ShoppingBag } from "lucide-react";
import { getArticleCmsCapabilities, getCmsUsers, type CmsRoleOption } from "@/lib/shop/api";

export const Route = createFileRoute("/_authenticated/admin-users")({ component: AdminUsersPage });
type UserGroup = { key: string; title: string; description: string };
const userCardGridClass = "grid w-full min-w-0 grid-cols-1 items-stretch gap-3 sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))] xl:grid-cols-[repeat(3,minmax(0,1fr))]";

function UserGroupSection({ group, search }: { group: UserGroup; search: string }) {
  const query = useInfiniteQuery({
    queryKey: ["cms", "users", group.key, search],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => getCmsUsers({ data: { role: group.key, search, page: pageParam } }),
    getNextPageParam: (lastPage, pages) => lastPage.next ? pages.length + 1 : undefined,
  });
  const users = query.data?.pages.flatMap((page) => page.results) ?? [];
  const total = query.data?.pages[0]?.count ?? 0;
  return <section className="flex h-[290px] min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-sm">
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-3">
      <div className="min-w-0"><h2 className="truncate text-sm font-bold">{group.title}</h2><p className="mt-1 truncate text-[11px] text-muted-foreground">{group.description}</p></div>
      <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-[11px] tabular-nums">{total.toLocaleString("fa-IR")}</span>
    </div>
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      {query.isLoading ? <div className="flex flex-1 items-center justify-center p-5 text-center text-xs text-muted-foreground">در حال دریافت فهرست…</div> :
        query.isError ? <div className="flex flex-1 items-center justify-between p-4 text-xs text-destructive"><span>{query.error.message}</span><button onClick={() => query.refetch()} aria-label="تلاش دوباره"><RefreshCw className="h-4 w-4" /></button></div> :
        users.length ? <div className="divide-y divide-border">{users.map((user) => <Link key={user.id} to="/admin-users/$userId" params={{ userId: String(user.id) }} className="flex min-h-8 items-center gap-1.5 px-2 py-1 transition hover:bg-muted/50">
          <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"><UserRound className="h-2.5 w-2.5" /></span>
          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold leading-6">{[user.first_name, user.last_name].filter(Boolean).join(" ") || user.username}</span><span className="block truncate text-[11px] leading-5 text-muted-foreground" dir="ltr">{user.email || user.username}</span></span>
          <ArrowRight className="h-3 w-3 shrink-0 rotate-180 text-muted-foreground" />
        </Link>)}
          {query.hasNextPage && <div className="border-t border-border p-1.5 text-center"><button onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-primary/5 disabled:opacity-50"><ChevronDown className="h-3.5 w-3.5" />{query.isFetchingNextPage ? "در حال دریافت…" : "نمایش ۵ کاربر بیشتر"}</button></div>}
        </div> : <div className="flex flex-1 items-center justify-center p-5 text-center text-xs text-muted-foreground">کاربری در این بخش پیدا نشد.</div>}
    </div>
  </section>;
}

function AdminUsersPage() {
  const location = useLocation();
  const [search, setSearch] = useState("");
  const capabilities = useQuery({ queryKey: ["cms", "capabilities"], queryFn: () => getArticleCmsCapabilities(), staleTime: 60_000, retry: 2, refetchOnWindowFocus: false });
  const bootstrap = useQuery({ queryKey: ["cms", "users", "roles"], queryFn: () => getCmsUsers({ data: { role: "ordinary", page: 1 } }), enabled: !!capabilities.data?.permissions.manage_roles });
  const roles: CmsRoleOption[] = bootstrap.data?.roles ?? [];
  if (/^\/admin-users\/\d+\/?$/.test(location.pathname)) return <Outlet />;
  const rolePriority = ["مدیر محتوا", "ناشر", "ویراستار", "نویسنده"];
  const orderedRoles = [...roles].sort((a, b) => {
    const aRank = rolePriority.indexOf(a.name);
    const bRank = rolePriority.indexOf(b.name);
    return (aRank < 0 ? rolePriority.length : aRank) - (bRank < 0 ? rolePriority.length : bRank) || a.name.localeCompare(b.name, "fa");
  });
  const groups: UserGroup[] = [
    { key: "superuser", title: "مدیرکل‌های سیستم", description: "حساب‌های دارای دسترسی کامل Django" },
    ...orderedRoles.map((role) => ({ key: String(role.id), title: role.name, description: "کاربران دارای این نقش مدیریتی" })),
    { key: "admin", title: "ادمین‌های ساده", description: "ادمین‌های بدون نقش مدیریتی" },
  ];
  if (capabilities.isLoading || (capabilities.data?.permissions.manage_roles && bootstrap.isLoading)) return <main dir="rtl" className="mx-auto max-w-7xl p-8 text-sm text-muted-foreground">در حال دریافت اطلاعات کاربران…</main>;
  if (!capabilities.data?.permissions.manage_roles) return <main dir="rtl" className="mx-auto max-w-3xl p-8"><div className="rounded-2xl border border-destructive/30 bg-card p-6 text-sm">شما اجازه مدیریت کاربران را ندارید.</div></main>;
  return <main dir="rtl" className="min-h-screen bg-muted/30"><div className="mx-auto max-w-[1800px] px-3 py-5 sm:px-4 lg:px-6">
    <Link to="/admin-articles" className="mb-4 inline-flex items-center gap-2 text-xs text-muted-foreground hover:text-primary"><ArrowRight className="h-3.5 w-3.5" />بازگشت به داشبورد مقاله‌ها</Link>
    <Link to="/admin-customer-insights" className="mb-4 inline-flex items-center gap-2 rounded-xl border border-primary/25 bg-primary/5 px-3 py-2.5 text-xs font-semibold text-primary hover:bg-primary/10"><ShoppingBag className="h-4 w-4" />سفارش‌ها و ارزش مشتریان فروشگاه</Link>
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground"><Shield className="h-4 w-4" />مدیریت کاربران</div><h1 className="text-xl font-bold">کاربران و مدیران</h1><p className="mt-1 text-xs text-muted-foreground">فهرست کاربران بر اساس نوع حساب و نقش مدیریتی</p></div>
      <label className="relative block w-full sm:max-w-sm"><Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="جست‌وجوی نام، ایمیل یا نام کاربری" className="w-full rounded-lg border border-border bg-card py-2.5 pr-9 pl-3 text-xs outline-none focus:border-primary" /></label>
    </header>
    {bootstrap.isError && <div role="alert" className="mb-4 rounded-xl border border-destructive/30 p-3 text-xs">{bootstrap.error.message}</div>}
    <section className="rounded-2xl border border-primary/20 bg-card p-3 shadow-sm sm:p-4">
      <div className="mb-3 flex items-center gap-2 border-b border-border pb-3"><Shield className="h-4 w-4 text-primary" /><div><h2 className="text-sm font-bold">مدیران و اعضای تیم مدیریت</h2><p className="mt-1 text-[11px] text-muted-foreground">حساب‌های مدیرکل و کاربران دارای نقش مدیریتی</p></div></div>
      <div className={userCardGridClass}>{groups.map((group) => <UserGroupSection key={group.key} group={group} search={search} />)}</div>
    </section>
    <section data-section="other-users" className="mt-4 rounded-2xl border border-border bg-card p-3 shadow-sm sm:p-4">
      <div className="mb-3 flex items-center gap-2 border-b border-border pb-3"><UserRound className="h-4 w-4 text-muted-foreground" /><div><h2 className="text-sm font-bold">سایر کاربران</h2><p className="mt-1 text-[11px] text-muted-foreground">کاربران عادی، حساب‌های مسدودشده و حساب‌های غیرفعال</p></div></div>
      <div className={userCardGridClass}>
        <UserGroupSection group={{ key: "ordinary", title: "کاربران عادی", description: "کاربران بدون نقش مدیریتی و دسترسی ادمین" }} search={search} />
        <UserGroupSection group={{ key: "blocked", title: "کاربران مسدودشده", description: "حساب‌هایی که محدودیت فعالیت فعال دارند" }} search={search} />
        <UserGroupSection group={{ key: "inactive", title: "کاربران غیرفعال", description: "حساب‌هایی که وضعیت فعال ندارند" }} search={search} />
      </div>
    </section>
  </div></main>;
}
