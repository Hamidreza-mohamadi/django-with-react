import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ArrowRight, Search, Shield, UserRound, ChevronDown, RefreshCw } from "lucide-react";
import { getArticleCmsCapabilities, getCmsUsers, type CmsRoleOption } from "@/lib/shop/api";

export const Route = createFileRoute("/_authenticated/admin-users")({ component: AdminUsersPage });
type UserGroup = { key: string; title: string; description: string };

function UserGroupSection({ group, search }: { group: UserGroup; search: string }) {
  const query = useInfiniteQuery({
    queryKey: ["cms", "users", group.key, search],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => getCmsUsers({ data: { role: group.key, search, page: pageParam } }),
    getNextPageParam: (lastPage, pages) => lastPage.next ? pages.length + 1 : undefined,
  });
  const users = query.data?.pages.flatMap((page) => page.results) ?? [];
  const total = query.data?.pages[0]?.count ?? 0;
  return <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
      <div><h2 className="font-bold">{group.title}</h2><p className="mt-1 text-xs text-muted-foreground">{group.description}</p></div>
      <span className="rounded-full bg-muted px-3 py-1 text-xs tabular-nums">{total.toLocaleString("fa-IR")} نفر</span>
    </div>
    {query.isLoading ? <div className="p-6 text-center text-sm text-muted-foreground">در حال دریافت فهرست…</div> :
      query.isError ? <div className="flex items-center justify-between p-5 text-sm text-destructive"><span>{query.error.message}</span><button onClick={() => query.refetch()} aria-label="تلاش دوباره"><RefreshCw className="h-4 w-4" /></button></div> :
      users.length ? <div className="divide-y divide-border">{users.map((user) => <Link key={user.id} to="/admin-users/$userId" params={{ userId: String(user.id) }} className="flex items-center gap-3 px-5 py-4 transition hover:bg-muted/50">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"><UserRound className="h-5 w-5" /></span>
        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{[user.first_name, user.last_name].filter(Boolean).join(" ") || user.username}</span><span className="mt-1 block truncate text-xs text-muted-foreground" dir="ltr">{user.email || user.username}</span></span>
        <span className="hidden text-xs text-muted-foreground sm:block" dir="ltr">@{user.username}</span><ArrowRight className="h-4 w-4 rotate-180 text-muted-foreground" />
      </Link>)}</div> : <p className="p-6 text-center text-sm text-muted-foreground">کاربری در این بخش پیدا نشد.</p>}
    {query.hasNextPage && <div className="border-t border-border p-3 text-center"><button onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage} className="inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50"><ChevronDown className="h-4 w-4" />{query.isFetchingNextPage ? "در حال دریافت…" : "نمایش ۱۰ کاربر بیشتر"}</button></div>}
  </section>;
}

function AdminUsersPage() {
  const [search, setSearch] = useState("");
  const capabilities = useQuery({ queryKey: ["cms", "capabilities"], queryFn: () => getArticleCmsCapabilities() });
  const bootstrap = useQuery({ queryKey: ["cms", "users", "roles"], queryFn: () => getCmsUsers({ data: { role: "ordinary", page: 1 } }), enabled: !!capabilities.data?.permissions.manage_roles });
  const roles: CmsRoleOption[] = bootstrap.data?.roles ?? [];
  const groups: UserGroup[] = [
    { key: "superuser", title: "مدیرکل‌های سیستم", description: "حساب‌های دارای دسترسی کامل Django" },
    ...roles.map((role) => ({ key: String(role.id), title: role.name, description: "کاربران دارای این نقش مدیریتی" })),
    { key: "ordinary", title: "کاربران عادی", description: "کاربرانی که نقش مدیریتی ندارند" },
  ];
  if (capabilities.isLoading || (capabilities.data?.permissions.manage_roles && bootstrap.isLoading)) return <main dir="rtl" className="mx-auto max-w-7xl p-8 text-sm text-muted-foreground">در حال دریافت اطلاعات کاربران…</main>;
  if (!capabilities.data?.permissions.manage_roles) return <main dir="rtl" className="mx-auto max-w-3xl p-8"><div className="rounded-2xl border border-destructive/30 bg-card p-6 text-sm">شما اجازه مدیریت کاربران را ندارید.</div></main>;
  return <main dir="rtl" className="min-h-screen bg-muted/30"><div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
    <Link to="/admin-articles" className="mb-5 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-primary"><ArrowRight className="h-4 w-4" />بازگشت به داشبورد مقاله‌ها</Link>
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4"><div><div className="mb-2 flex items-center gap-2 text-sm text-muted-foreground"><Shield className="h-4 w-4" />مدیریت کاربران</div><h1 className="text-2xl font-bold">کاربران و مدیران</h1><p className="mt-2 text-sm text-muted-foreground">فهرست کاربران بر اساس نوع حساب و نقش مدیریتی</p></div>
      <label className="relative block w-full sm:max-w-sm"><Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="جست‌وجوی نام، ایمیل یا نام کاربری" className="w-full rounded-xl border border-border bg-card py-3 pr-9 pl-3 text-sm outline-none focus:border-primary" /></label>
    </header>
    {bootstrap.isError && <div role="alert" className="mb-5 rounded-xl border border-destructive/30 p-4 text-sm">{bootstrap.error.message}</div>}
    <div className="space-y-5">{groups.map((group) => <UserGroupSection key={group.key} group={group} search={search} />)}</div>
  </div></main>;
}
