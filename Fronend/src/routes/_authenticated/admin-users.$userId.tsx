import { useEffect, useState } from "react";
import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Save, Shield, UserRound, Clock3 } from "lucide-react";
import { getArticleCmsCapabilities, getCmsUserDetail, getCmsUsers, getCurrentUser, updateCmsUser } from "@/lib/shop/api";

export const Route = createFileRoute("/_authenticated/admin-users/$userId")({ component: AdminUserDetailPage });
const formatDate = (value: string | null) => value ? new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)) : "ثبت نشده";
const toLocalDateTimeInput = (value: Date) => new Date(value.getTime() - value.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

function AdminUserDetailPage() {
  const { userId } = useParams({ from: "/_authenticated/admin-users/$userId" });
  const id = Number(userId);
  const client = useQueryClient();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<number | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [manageUsers, setManageUsers] = useState(false);
  const [manageComments, setManageComments] = useState(false);
  const [isSuperuser, setIsSuperuser] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isBlocked, setIsBlocked] = useState(false);
  const [blockUntil, setBlockUntil] = useState("");
  const [blockReason, setBlockReason] = useState("");
  const [message, setMessage] = useState("");
  const capabilities = useQuery({ queryKey: ["cms", "capabilities"], queryFn: () => getArticleCmsCapabilities(), staleTime: 60_000, retry: 2, refetchOnWindowFocus: false });
  const currentUser = useQuery({ queryKey: ["auth", "me"], queryFn: () => getCurrentUser() });
  const detail = useQuery({ queryKey: ["cms", "users", id], queryFn: () => getCmsUserDetail({ data: { userId: id, historyPage: 1 } }), enabled: Number.isInteger(id) && id > 0 && !!capabilities.data?.permissions.manage_roles });
  const historyQuery = useInfiniteQuery({
    queryKey: ["cms", "users", id, "history"],
    initialPageParam: 2,
    queryFn: ({ pageParam }) => getCmsUserDetail({ data: { userId: id, historyPage: pageParam } }),
    getNextPageParam: (lastPage, pages) => lastPage.history.next ? pages.length + 2 : undefined,
    enabled: false,
  });
  const rolesQuery = useQuery({ queryKey: ["cms", "users", "roles"], queryFn: () => getCmsUsers({ data: { role: "ordinary", page: 1 } }), enabled: !!capabilities.data?.permissions.manage_roles });
  const user = detail.data?.user;
  useEffect(() => {
    if (!user) return;
    setFirstName(user.first_name);
    setLastName(user.last_name);
    setEmail(user.email);
    setRole(user.groups[0]?.id ?? null);
    setIsAdmin(user.is_admin || user.is_superuser);
    setManageUsers(user.manage_users);
    setManageComments(user.manage_comments);
    setIsSuperuser(user.is_superuser);
    setIsBlocked(user.is_blocked);
    setBlockUntil(user.blocked_until ? toLocalDateTimeInput(new Date(user.blocked_until)) : "");
    setBlockReason(user.block_reason || "");
    setNewPassword("");
    setConfirmPassword("");
    setMessage("");
  }, [user]);
  const isSelf = user?.id === currentUser.data?.id;
  const isCurrentContentManager = !!capabilities.data?.permissions.manage_roles && !capabilities.data?.permissions.is_superuser;
  const isTargetContentManager = !!user?.groups.some((group) => group.name === "مدیر محتوا");
  const canEditTarget = !!user && !isSelf && (!user.is_superuser || !!capabilities.data?.permissions.is_superuser) && !(isCurrentContentManager && isTargetContentManager);
  const canEditBasics = canEditTarget || isSelf;
  const mutation = useMutation({
    mutationFn: () => updateCmsUser({ data: isSelf && !capabilities.data?.permissions.is_superuser
      ? { userId: id, first_name: firstName, last_name: lastName, ...(newPassword ? { new_password: newPassword } : {}) }
      : { userId: id, first_name: firstName, last_name: lastName, email, role: isAdmin ? role : null, is_admin: isAdmin, manage_users: isAdmin && manageUsers, manage_comments: isAdmin && manageComments, ...(capabilities.data?.permissions.is_superuser ? { is_superuser: isSuperuser } : {}), ...(newPassword ? { new_password: newPassword } : {}), is_blocked: isBlocked, blocked_until: isBlocked && blockUntil ? new Date(blockUntil).toISOString() : null, block_reason: isBlocked ? blockReason : "" } }),
    onSuccess: async () => {
      setMessage("اطلاعات کاربر با موفقیت ذخیره شد.");
      setNewPassword("");
      setConfirmPassword("");
      await Promise.all([
        client.invalidateQueries({ queryKey: ["cms", "users"] }),
        client.invalidateQueries({ queryKey: ["cms", "users", id] }),
      ]);
    },
    onError: (error) => setMessage(error instanceof Error ? error.message : "ذخیره اطلاعات ناموفق بود."),
  });

  if (capabilities.isLoading || detail.isLoading || rolesQuery.isLoading) return <main dir="rtl" className="mx-auto max-w-4xl p-8 text-sm text-muted-foreground">در حال دریافت اطلاعات کاربر…</main>;
  if (!capabilities.data?.permissions.manage_roles) return <main dir="rtl" className="mx-auto max-w-3xl p-8 text-sm">شما اجازه مدیریت کاربران را ندارید.</main>;
  if (detail.isError || rolesQuery.isError || !user) return <main dir="rtl" className="mx-auto max-w-4xl p-8"><p className="rounded-xl border border-destructive/30 p-5 text-sm">{detail.error?.message ?? rolesQuery.error?.message ?? "کاربر پیدا نشد."}</p></main>;
  const roleName = user.is_superuser ? "مدیرکل سیستم" : user.groups[0]?.name ?? "بدون نقش مدیریتی";
  const hasMoreHistory = historyQuery.data ? historyQuery.hasNextPage : !!detail.data.history.next;

  return <main dir="rtl" className="min-h-screen bg-muted/30"><div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
    <Link to="/admin-users" className="mb-5 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-primary"><ArrowRight className="h-4 w-4" />بازگشت به فهرست کاربران</Link>
    <header className="mb-6 flex items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-primary/10 text-primary"><UserRound className="h-6 w-6" /></span><div><h1 className="text-2xl font-bold">تنظیمات کاربر</h1><p className="mt-1 text-sm text-muted-foreground">@{user.username} · {roleName}</p></div></header>
    {message && <div role="status" className="mb-5 rounded-xl border border-border bg-card p-3 text-sm">{message}</div>}
    {isSelf && <div className="mb-5 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-sm">در حساب خودتان فقط امکان تغییر نام، نام خانوادگی و رمز عبور وجود دارد.</div>}
    {!canEditTarget && !isSelf && <div className="mb-5 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-sm">شما اجازه ویرایش این حساب را ندارید.</div>}
    {user.is_superuser && !capabilities.data.permissions.is_superuser && <div className="mb-5 rounded-xl border border-border bg-card p-3 text-sm text-muted-foreground">حساب مدیرکل سیستم فقط توسط مدیرکل قابل ویرایش است.</div>}
    <form onSubmit={(event) => { event.preventDefault(); if (!canEditBasics) return; if (isSuperuser && !user.is_superuser && !window.confirm("آیا مطمئن هستید؟ این کاربر به مدیرکل سیستم تبدیل می‌شود و دسترسی کامل به تمام بخش‌های Django خواهد داشت.")) { setIsSuperuser(false); return; } if (newPassword !== confirmPassword) { setMessage("تکرار رمز عبور با رمز جدید مطابقت ندارد."); return; } mutation.mutate(); }} className="space-y-5">
      <section className="rounded-2xl border border-border bg-card p-5">
        <h2 className="mb-4 font-semibold">اطلاعات پایه</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-2 text-sm"><span>نام</span><input value={firstName} onChange={(e) => setFirstName(e.target.value)} disabled={!canEditBasics} className="w-full rounded-lg border border-border bg-background px-3 py-2.5 outline-none focus:border-primary disabled:opacity-60" /></label>
          <label className="space-y-2 text-sm"><span>نام خانوادگی</span><input value={lastName} onChange={(e) => setLastName(e.target.value)} disabled={!canEditBasics} className="w-full rounded-lg border border-border bg-background px-3 py-2.5 outline-none focus:border-primary disabled:opacity-60" /></label>
          <label className="space-y-2 text-sm"><span>ایمیل</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={!canEditTarget} className="w-full rounded-lg border border-border bg-background px-3 py-2.5 outline-none focus:border-primary disabled:opacity-60" /></label>
          <label className="space-y-2 text-sm"><span>نام کاربری</span><input value={user.username} readOnly className="w-full rounded-lg border border-border bg-muted px-3 py-2.5 text-muted-foreground" dir="ltr" /></label>
        </div>
        <div className="mt-4 grid gap-2 text-xs text-muted-foreground sm:grid-cols-2"><p>تاریخ عضویت: {formatDate(user.date_joined)}</p><p>آخرین ورود: {formatDate(user.last_login)}</p></div>
      </section>
      <section className="rounded-2xl border border-border bg-card p-5">
        <div className="mb-4 flex items-center gap-2"><Shield className="h-5 w-5 text-primary" /><h2 className="font-semibold">دسترسی‌های ادمین</h2></div>
        {(user.is_superuser || isSuperuser) ? <p className="mb-3 rounded-lg bg-muted p-3 text-sm">این حساب مدیرکل سیستم است و دسترسی کامل دارد.</p> : null}
        <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-border p-3 text-sm font-medium">
          <input type="checkbox" checked={isAdmin} onChange={(event) => { setIsAdmin(event.target.checked); if (!event.target.checked) { setRole(null); setManageUsers(false); setManageComments(false); } }} disabled={!canEditTarget || user.is_superuser} className="h-4 w-4 accent-primary" />
          این کاربر ادمین باشد
        </label>
        {(isAdmin || isSelf) && <>
          <div className="mt-4 border-t border-border pt-4">
            <h3 className="mb-3 text-sm font-semibold">نقش مدیریتی (اختیاری)</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {!user.is_superuser && <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-border p-3 text-sm"><input type="radio" name="role" checked={role === null} onChange={() => { const wasManager = rolesQuery.data?.roles.some((item) => item.id === role && item.name === "مدیر محتوا"); setRole(null); if (wasManager) { setManageUsers(false); setManageComments(false); } }} disabled={!canEditTarget} className="accent-primary" />ادمین ساده، بدون نقش</label>}
              {!user.is_superuser && rolesQuery.data.roles.map((item) => <label key={item.id} className="flex cursor-pointer items-center gap-3 rounded-xl border border-border p-3 text-sm hover:bg-muted/50"><input type="radio" name="role" checked={role === item.id} onChange={() => { const wasManager = rolesQuery.data?.roles.some((current) => current.id === role && current.name === "مدیر محتوا"); setRole(item.id); if (item.name === "مدیر محتوا") { setManageUsers(true); setManageComments(true); } else if (wasManager) { setManageUsers(false); setManageComments(false); } }} disabled={!canEditTarget} className="accent-primary" />{item.name}</label>)}
              {capabilities.data.permissions.is_superuser && !isSelf && <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 text-sm font-semibold"><input type="checkbox" checked={isSuperuser} onChange={(event) => { setIsSuperuser(event.target.checked); if (event.target.checked) { setIsAdmin(true); setRole(null); } }} disabled={!canEditTarget} className="h-4 w-4 accent-amber-600" />مدیرکل سیستم</label>}
            </div>

          </div>
          {!user.is_superuser && <div className="mt-4 space-y-3 border-t border-border pt-4">
            <h3 className="text-sm font-semibold">دسترسی‌های تکمیلی</h3>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3 text-sm">
              <input type="checkbox" checked={manageUsers} onChange={(event) => setManageUsers(event.target.checked)} disabled={!canEditTarget} className="mt-0.5 h-4 w-4 accent-primary" />
              <span><span className="block font-medium">مدیریت کاربران</span><span className="mt-1 block text-xs text-muted-foreground">اجازه مشاهده فهرست کاربران و تغییر تنظیمات آن‌ها</span></span>
            </label>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3 text-sm">
              <input type="checkbox" checked={manageComments} onChange={(event) => setManageComments(event.target.checked)} disabled={!canEditTarget} className="mt-0.5 h-4 w-4 accent-primary" />
              <span><span className="block font-medium">مدیریت دیدگاه‌ها</span><span className="mt-1 block text-xs text-muted-foreground">اجازه بررسی، تأیید و رد دیدگاه‌ها</span></span>
            </label>
          </div>}
        </>}
      </section>
      <section className="rounded-2xl border border-destructive/30 bg-card p-5">
        <div className="mb-4 flex items-center gap-2"><Shield className="h-5 w-5 text-destructive" /><h2 className="font-semibold">محدودیت فعالیت کاربر</h2></div>
        <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-border p-3 text-sm font-medium">
          <input type="checkbox" checked={isBlocked} onChange={(event) => { setIsBlocked(event.target.checked); if (!event.target.checked) { setBlockUntil(""); setBlockReason(""); } }} disabled={!canEditTarget} className="h-4 w-4 accent-destructive" />
          مسدودکردن فعالیت این کاربر
        </label>
        {isBlocked && <>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="space-y-2 text-sm"><span>نوع مسدودیت</span><select value={blockUntil ? "temporary" : "permanent"} onChange={(event) => setBlockUntil(event.target.value === "permanent" ? "" : toLocalDateTimeInput(new Date(Date.now() + 86400000)))} disabled={!canEditTarget} className="w-full rounded-lg border border-border bg-background px-3 py-2.5"><option value="permanent">دائم تا لغو دستی</option><option value="temporary">موقت تا تاریخ مشخص</option></select></label>
            {blockUntil && <label className="space-y-2 text-sm"><span>پایان مسدودیت</span><input type="datetime-local" value={blockUntil} onChange={(event) => setBlockUntil(event.target.value)} min={toLocalDateTimeInput(new Date())} disabled={!canEditTarget} className="w-full rounded-lg border border-border bg-background px-3 py-2.5" /></label>}
          </div>
          <label className="mt-4 block space-y-2 text-sm"><span>دلیل مسدودیت (برای نمایش به کاربر)</span><textarea value={blockReason} onChange={(event) => setBlockReason(event.target.value)} maxLength={500} disabled={!canEditTarget} className="min-h-20 w-full rounded-lg border border-border bg-background px-3 py-2.5" placeholder="مثلاً نقض قوانین گفتگو" /></label>
        </>}
        <p className="mt-3 text-xs text-muted-foreground">کاربر همچنان می‌تواند سایت را مشاهده کند و پروفایل، بایو و تنظیمات حسابش را تغییر دهد؛ سایر درخواست‌های تغییردهنده از سمت سرور رد می‌شوند.</p>
      </section>
      <section className="rounded-2xl border border-border bg-card p-5">
        <div className="mb-4 flex items-center gap-2"><Shield className="h-5 w-5 text-primary" /><h2 className="font-semibold">تغییر رمز عبور</h2></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-2 text-sm"><span>رمز عبور جدید</span><input type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} disabled={!canEditBasics} placeholder="برای حفظ رمز فعلی خالی بگذارید" className="w-full rounded-lg border border-border bg-background px-3 py-2.5 outline-none focus:border-primary disabled:opacity-60" dir="ltr" /></label>
          <label className="space-y-2 text-sm"><span>تکرار رمز عبور جدید</span><input type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} disabled={!canEditBasics} className="w-full rounded-lg border border-border bg-background px-3 py-2.5 outline-none focus:border-primary disabled:opacity-60" dir="ltr" /></label>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">رمز عبور با قوانین امنیتی Django بررسی می‌شود؛ پس از تغییر، نشست‌ها و توکن‌های قبلی کاربر لغو می‌شوند.</p>
      </section>
      <section className="rounded-2xl border border-border bg-card p-5">
        <div className="mb-4 flex items-center gap-2"><Clock3 className="h-5 w-5 text-primary" /><h2 className="font-semibold">تاریخچه تغییرات</h2></div>
        {(detail.data.history.results.length || historyQuery.data?.pages.some((page) => page.history.results.length)) ? <div className="max-h-36 space-y-2 overflow-y-auto pl-2">
          {[...detail.data.history.results, ...(historyQuery.data?.pages.flatMap((page) => page.history.results) ?? [])].map((item) => <div key={item.id} className="border-r-2 border-border pr-2"><p className="text-xs leading-5">{item.message}</p><p className="mt-0.5 text-[10px] text-muted-foreground">{item.actor} · {formatDate(item.created_at)}</p></div>)}
          {hasMoreHistory && <button type="button" onClick={() => historyQuery.fetchNextPage()} disabled={historyQuery.isFetchingNextPage} className="flex w-full items-center justify-center gap-1 rounded-lg border border-border py-2 text-xs font-medium text-primary hover:bg-muted disabled:opacity-50">{historyQuery.isFetchingNextPage ? "در حال دریافت…" : "نمایش تغییرات بیشتر"}</button>}
        </div> : <p className="text-sm text-muted-foreground">تاریخچه‌ای ثبت نشده است.</p>}
      </section>
      <div className="flex justify-end"><button type="submit" disabled={!canEditBasics || mutation.isPending} className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-50"><Save className="h-4 w-4" />{mutation.isPending ? "در حال ذخیره…" : "ذخیره تغییرات"}</button></div>
    </form>
  </div></main>;
}
