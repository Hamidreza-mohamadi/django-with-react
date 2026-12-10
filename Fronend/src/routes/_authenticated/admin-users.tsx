import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Check, Clock3, LockKeyhole, RefreshCw, Search, Shield, ShieldAlert, UserCheck, UserRound, UserX } from "lucide-react";
import {
  getArticleCmsCapabilities,
  getCmsUserDetail,
  getCurrentUser,
  getCmsUsers,
  updateCmsUser,
} from "@/lib/shop/api";

export const Route = createFileRoute("/_authenticated/admin-users")({
  component: AdminUsersPage,
});

const dateTime = (value: string | null) => value
  ? new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value))
  : "هرگز";

function AdminUsersPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [roleIds, setRoleIds] = useState<number[]>([]);
  const [permissionIds, setPermissionIds] = useState<number[]>([]);
  const [isActive, setIsActive] = useState(true);
  const [isSuperuser, setIsSuperuser] = useState(false);
  const [message, setMessage] = useState("");
  const capabilities = useQuery({ queryKey: ["cms", "capabilities"], queryFn: () => getArticleCmsCapabilities() });
  const usersQuery = useQuery({
    queryKey: ["cms", "users", search],
    queryFn: () => getCmsUsers({ data: { search } }),
    enabled: !!capabilities.data?.permissions.manage_roles,
  });
  const detailQuery = useQuery({
    queryKey: ["cms", "users", selectedId],
    queryFn: () => getCmsUserDetail({ data: { userId: selectedId! } }),
    enabled: !!selectedId && !!capabilities.data?.permissions.manage_roles,
  });
  const currentUser = useQuery({ queryKey: ["auth", "me"], queryFn: () => getCurrentUser() });
  const selected = detailQuery.data?.user;
  const isSelf = selected?.id === currentUser.data?.id;
  const mutation = useMutation({
    mutationFn: () => updateCmsUser({
      data: {
        userId: selectedId!,
        is_active: isActive,
        ...(capabilities.data?.permissions.is_superuser ? { is_superuser: isSuperuser } : {}),
        groups: roleIds,
        permissions: permissionIds,
      },
    }),
    onSuccess: async () => {
      setMessage("تغییرات دسترسی با موفقیت ذخیره شد.");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["cms", "users"] }),
        queryClient.invalidateQueries({ queryKey: ["cms", "users", selectedId] }),
        queryClient.invalidateQueries({ queryKey: ["cms", "capabilities"] }),
      ]);
    },
    onError: (error) => setMessage(error instanceof Error ? error.message : "ذخیره تغییرات ناموفق بود."),
  });

  const revokeSessionsMutation = useMutation({
    mutationFn: () => updateCmsUser({ data: { userId: selectedId!, revoke_sessions: true } }),
    onSuccess: async () => {
      setMessage("تمام نشست‌ها و توکن‌های این کاربر لغو شد.");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["cms", "users"] }),
        queryClient.invalidateQueries({ queryKey: ["cms", "users", selectedId] }),
      ]);
    },
    onError: (error) => setMessage(error instanceof Error ? error.message : "لغو نشست‌ها ناموفق بود."),
  });

  useEffect(() => {
    if (!selectedId && usersQuery.data?.users.length) setSelectedId(usersQuery.data.users[0].id);
  }, [selectedId, usersQuery.data]);

  useEffect(() => {
    if (!selected) return;
    setRoleIds(selected.groups.map((item) => item.id));
    setPermissionIds(selected.permissions.map((item) => item.id));
    setIsActive(selected.is_active);
    setIsSuperuser(selected.is_superuser);
    setMessage("");
  }, [selected]);

  const roleOptions = usersQuery.data?.roles ?? [];
  const permissionOptions = usersQuery.data?.permissions ?? [];
  const selectedName = useMemo(() => selected ? [selected.first_name, selected.last_name].filter(Boolean).join(" ") || selected.username : "", [selected]);
  const canEdit = !!selected && !isSelf && (!selected.is_superuser || !!capabilities.data?.permissions.is_superuser);

  if (capabilities.isLoading) return <main dir="rtl" className="mx-auto max-w-7xl p-8 text-sm text-muted-foreground">در حال بررسی دسترسی…</main>;
  if (!capabilities.data?.permissions.manage_roles) return <main dir="rtl" className="mx-auto max-w-3xl p-8"><div className="rounded-2xl border border-destructive/30 bg-card p-6 text-sm">شما اجازه مدیریت کاربران را ندارید.</div></main>;

  return (
    <main dir="rtl" className="min-h-screen bg-muted/30">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <Link to="/admin-articles" className="mb-5 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-primary"><ArrowRight className="h-4 w-4" /> بازگشت به داشبورد مقاله‌ها</Link>
        <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm text-muted-foreground"><Shield className="h-4 w-4" /> امنیت و دسترسی</div>
            <h1 className="mt-1 text-2xl font-bold">مدیریت کاربران</h1>
            <p className="mt-2 text-sm text-muted-foreground">فعال‌سازی حساب، تعیین نقش‌ها، مجوزهای اختصاصی و مشاهده سوابق تغییر دسترسی</p>
          </div>
          <div className="rounded-xl border border-border bg-card px-4 py-2 text-sm"><span className="font-bold tabular-nums">{usersQuery.data?.total ?? 0}</span> کاربر</div>
        </header>

        {message && <div role="status" className="mb-5 rounded-xl border border-border bg-card p-3 text-sm">{message}</div>}
        {usersQuery.isError && <div className="mb-5 flex items-center justify-between rounded-xl border border-destructive/30 p-3 text-sm"><span>{usersQuery.error.message}</span><button onClick={() => usersQuery.refetch()}><RefreshCw className="h-4 w-4" /></button></div>}

        <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
          <aside className="overflow-hidden rounded-2xl border border-border bg-card">
            <div className="border-b border-border p-4">
              <label className="relative block">
                <Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input value={search} onChange={(event) => { setSearch(event.target.value); setSelectedId(null); }} placeholder="جست‌وجوی نام، ایمیل یا نام کاربری" className="w-full rounded-lg border border-border bg-background py-2 pr-9 pl-3 text-sm outline-none focus:border-primary" />
              </label>
            </div>
            <div className="max-h-[720px] overflow-y-auto p-2">
              {usersQuery.isLoading ? <p className="p-5 text-center text-sm text-muted-foreground">در حال دریافت کاربران…</p> :
                usersQuery.data?.users.map((user) => (
                  <button key={user.id} onClick={() => setSelectedId(user.id)} className={`mb-1 flex w-full items-center gap-3 rounded-xl p-3 text-right transition hover:bg-muted ${selectedId === user.id ? "bg-primary/10 ring-1 ring-primary/30" : ""}`}>
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-muted"><UserRound className="h-4 w-4" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{[user.first_name, user.last_name].filter(Boolean).join(" ") || user.username}</span>
                      <span className="block truncate text-xs text-muted-foreground">@{user.username}</span>
                    </span>
                    {user.is_superuser ? <ShieldAlert className="h-4 w-4 text-primary" /> : user.is_active ? <UserCheck className="h-4 w-4 text-emerald-600" /> : <UserX className="h-4 w-4 text-destructive" />}
                  </button>
                ))}
              {!usersQuery.isLoading && !usersQuery.data?.users.length && <p className="p-5 text-center text-sm text-muted-foreground">کاربری پیدا نشد.</p>}
            </div>
          </aside>

          <section className="min-w-0 space-y-6">
            {!selectedId ? <div className="rounded-2xl border border-border bg-card p-10 text-center text-sm text-muted-foreground">برای مشاهده و ویرایش دسترسی، یک کاربر را انتخاب کنید.</div> :
              detailQuery.isLoading ? <div className="rounded-2xl border border-border bg-card p-10 text-center text-sm text-muted-foreground">در حال دریافت اطلاعات کاربر…</div> :
              detailQuery.isError ? <div className="rounded-2xl border border-destructive/30 bg-card p-5 text-sm">{detailQuery.error.message}</div> :
              selected && <>
                <section className="rounded-2xl border border-border bg-card p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <span className="grid h-12 w-12 place-items-center rounded-full bg-primary/10 text-primary"><UserRound className="h-6 w-6" /></span>
                      <div><h2 className="font-bold">{selectedName}</h2><p className="mt-1 text-sm text-muted-foreground">@{selected.username} · {selected.email}</p></div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <span className={`rounded-full px-3 py-1 text-xs ${selected.is_active ? "bg-emerald-100 text-emerald-800" : "bg-destructive/10 text-destructive"}`}>{selected.is_active ? "حساب فعال" : "حساب غیرفعال"}</span>
                      {selected.is_superuser && <span className="rounded-full bg-primary/10 px-3 py-1 text-xs text-primary">مدیرکل سیستم</span>}
                    </div>
                  </div>
                  <div className="mt-5 grid gap-3 text-xs text-muted-foreground sm:grid-cols-2">
                    <p>تاریخ عضویت: {dateTime(selected.date_joined)}</p><p>آخرین ورود: {dateTime(selected.last_login)}</p>
                  </div>
                </section>

                <section className="rounded-2xl border border-border bg-card p-5">
                  <div className="mb-4 flex items-center gap-2"><Shield className="h-5 w-5 text-primary" /><h3 className="font-semibold">وضعیت حساب و نقش‌ها</h3></div>
                  {selected.is_superuser && !capabilities.data?.permissions.is_superuser ? <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">حساب مدیرکل سیستم از این صفحه قابل تغییر نیست.</p> :
                    <div className="space-y-4">
                      <label className={`flex items-center justify-between rounded-xl border border-border p-3 ${canEdit ? "cursor-pointer" : "opacity-60"}`}>
                        <span><span className="block text-sm font-medium">حساب کاربری فعال باشد</span><span className="mt-1 block text-xs text-muted-foreground">با غیرفعال‌سازی، ورود کاربر فوراً مسدود و توکن‌های تمدید او باطل می‌شوند.</span></span>
                        <input type="checkbox" checked={isActive} disabled={!canEdit} onChange={(event) => setIsActive(event.target.checked)} className="h-4 w-4 accent-primary" />
                      </label>
                      {capabilities.data?.permissions.is_superuser && <label className="flex items-center justify-between rounded-xl border border-destructive/30 bg-destructive/5 p-3">
                        <span><span className="block text-sm font-medium">دسترسی مدیرکل سیستم</span><span className="mt-1 block text-xs text-muted-foreground">این مجوز به تمام بخش‌های Django دسترسی می‌دهد و فقط مدیرکل سیستم می‌تواند آن را تغییر دهد.</span></span>
                        <input type="checkbox" checked={isSuperuser} disabled={!canEdit} onChange={(event) => setIsSuperuser(event.target.checked)} className="h-4 w-4 accent-primary" />
                      </label>}
                      <div className="grid gap-2 sm:grid-cols-2">
                        {roleOptions.map((role) => <label key={role.id} className={`flex items-center gap-2 rounded-lg border border-border p-3 text-sm ${canEdit ? "cursor-pointer hover:bg-muted/50" : "opacity-60"}`}>
                          <input type="checkbox" disabled={!canEdit} checked={roleIds.includes(role.id)} onChange={(event) => setRoleIds((current) => event.target.checked ? [...current, role.id] : current.filter((id) => id !== role.id))} className="h-4 w-4 accent-primary" />
                          {role.name}
                        </label>)}
                      </div>
                    </div>}
                </section>

                <section className="rounded-2xl border border-border bg-card p-5">
                  <div className="mb-2 flex items-center gap-2"><LockKeyhole className="h-5 w-5 text-primary" /><h3 className="font-semibold">مجوزهای اختصاصی مقاله</h3></div>
                  <p className="mb-4 text-xs text-muted-foreground">این مجوزها مستقل از نقش‌ها هستند؛ محدودیت‌های امنیتی حذف مقاله و مدیریت دیدگاه همچنان در بک‌اند اعمال می‌شود.</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {permissionOptions.map((permission) => <label key={permission.id} className={`flex items-start gap-2 rounded-lg border border-border p-3 text-sm ${canEdit ? "cursor-pointer hover:bg-muted/50" : "opacity-60"}`}>
                      <input type="checkbox" disabled={!canEdit} checked={permissionIds.includes(permission.id)} onChange={(event) => setPermissionIds((current) => event.target.checked ? [...current, permission.id] : current.filter((id) => id !== permission.id))} className="mt-0.5 h-4 w-4 accent-primary" />
                      <span><span className="block font-medium">{permission.name}</span><span className="text-[11px] text-muted-foreground" dir="ltr">{permission.codename}</span></span>
                    </label>)}
                  </div>
                  <div className="mt-4 rounded-xl bg-muted/50 p-4">
                    <p className="mb-2 text-sm font-semibold">مجوزهای مؤثر فعلی</p>
                    {selected.is_superuser ? <p className="text-sm text-primary">تمام مجوزهای سیستم (مدیرکل)</p> :
                      selected.effective_permissions.length ? <div className="flex flex-wrap gap-2">
                        {selected.effective_permissions.map((code) => <span key={code} className="rounded-full border border-border bg-card px-2.5 py-1 text-xs">{permissionOptions.find((item) => item.codename === code)?.name ?? code}</span>)}
                      </div> : <p className="text-sm text-muted-foreground">هیچ مجوز مدیریتی مؤثری ندارد.</p>}
                  </div>
                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                    {isSelf ? <p className="text-xs text-muted-foreground">برای جلوگیری از قطع دسترسی خودتان، امکان تغییر نقش و وضعیت حساب فعلی وجود ندارد.</p> : <p className="text-xs text-muted-foreground">غیرفعال‌سازی حساب، توکن‌های تمدید فعال را نیز باطل می‌کند.</p>}
                    <div className="flex flex-wrap gap-2">
                      <button onClick={() => { if (canEdit && window.confirm("تمام نشست‌های فعال این کاربر لغو شود؟ او برای ورود مجدد باید دوباره وارد حساب شود.")) revokeSessionsMutation.mutate(); }} disabled={!canEdit || revokeSessionsMutation.isPending} className="inline-flex items-center gap-2 rounded-lg border border-destructive/40 px-4 py-2.5 text-sm text-destructive disabled:opacity-40"><UserX className="h-4 w-4" />{revokeSessionsMutation.isPending ? "در حال لغو…" : "لغو نشست‌های فعال"}</button>
                      <button onClick={() => mutation.mutate()} disabled={!canEdit || mutation.isPending} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-40"><Check className="h-4 w-4" />{mutation.isPending ? "در حال ذخیره…" : "ذخیره تغییرات"}</button>
                    </div>
                  </div>
                </section>

                <section className="rounded-2xl border border-border bg-card p-5">
                  <div className="mb-4 flex items-center gap-2"><Clock3 className="h-5 w-5 text-primary" /><h3 className="font-semibold">تاریخچه تغییر دسترسی</h3></div>
                  {detailQuery.data?.history.length ? <div className="space-y-3">{detailQuery.data.history.map((item) => <div key={item.id} className="border-r-2 border-border pr-3">
                    <p className="text-sm font-medium">{item.message}</p><p className="mt-1 text-xs text-muted-foreground">{item.actor} · {dateTime(item.created_at)}</p>
                  </div>)}</div> : <p className="text-sm text-muted-foreground">هنوز تغییری در دسترسی این کاربر ثبت نشده است.</p>}
                </section>
              </>}
          </section>
        </div>
      </div>
    </main>
  );
}
