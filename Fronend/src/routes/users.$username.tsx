import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, CalendarDays, UserRound, Settings2, Heart, Package, PencilLine } from "lucide-react";
import { getArticleCmsCapabilities, getCurrentUser, getOrders, getPublicProfile } from "@/lib/shop/api";
import { useFavorites } from "@/hooks/use-favorites";
import { ProductCard } from "@/components/shop/ProductCard";

export const Route = createFileRoute("/users/$username")({
  component: PublicUserProfilePage,
});

function PublicUserProfilePage() {
  const { username } = Route.useParams();
  const [clockNow, setClockNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const fetchProfile = useServerFn(getPublicProfile);
  const fetchOrders = useServerFn(getOrders);
  const { favorites, isLoading: favoritesLoading } = useFavorites();
  const { data: profile, isPending, isError } = useQuery({
    queryKey: ["public-profile", username],
    queryFn: () => fetchProfile({ data: { username } }),
    retry: false,
  });
  const { data: currentUser } = useQuery({ queryKey: ["auth", "me"], queryFn: () => getCurrentUser(), staleTime: 60_000 });
  const isOwnProfile = !!currentUser && currentUser.username.toLowerCase() === username.toLowerCase();
  const ordersQuery = useQuery({ queryKey: ["orders"], queryFn: () => fetchOrders(), enabled: isOwnProfile, staleTime: 30_000 });
  const { data: capabilities } = useQuery({
    queryKey: ["cms", "capabilities"],
    queryFn: () => getArticleCmsCapabilities(),
    enabled: !!profile,
    staleTime: 60_000,
    retry: 2,
    refetchOnWindowFocus: false,
  });
  const canManageUsers = !!capabilities?.permissions.is_superuser || !!capabilities?.permissions.manage_roles;

  const name = profile
    ? [profile.first_name, profile.last_name].filter(Boolean).join(" ").trim() || profile.username
    : username;

  return (
    <div className="min-h-[70vh] bg-gradient-to-b from-primary/5 via-background to-background py-10 sm:py-14" dir="rtl">
      <div className="container-shop max-w-4xl">
        <Link to="/" className="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground transition hover:text-primary">
          <ArrowRight className="h-4 w-4" /> بازگشت به فروشگاه
        </Link>

        {isPending ? (
          <div className="flex min-h-64 items-center justify-center rounded-3xl border border-border bg-card text-muted-foreground">
            <span className="ml-3 h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            در حال بارگذاری صفحه کاربر...
          </div>
        ) : isError || !profile ? (
          <div className="rounded-3xl border border-border bg-card px-6 py-16 text-center shadow-sm">
            <UserRound className="mx-auto h-12 w-12 text-muted-foreground/50" />
            <h1 className="mt-4 text-2xl font-extrabold text-foreground">این کاربر پیدا نشد</h1>
            <p className="mt-2 text-sm leading-7 text-muted-foreground">ممکن است نام کاربری اشتباه باشد یا حساب در دسترس نباشد.</p>
            <Link to="/" className="mt-6 inline-flex rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90">رفتن به فروشگاه</Link>
          </div>
        ) : (
          <>
          <article className="overflow-hidden rounded-3xl border border-border bg-card shadow-sm">
            <div className="h-36 bg-gradient-to-l from-primary/90 via-primary/60 to-sky-500/60 sm:h-48" />
            <div className="px-6 pb-8 sm:px-10">
              <div className="-mt-16 flex flex-col gap-4 sm:-mt-20 sm:flex-row sm:items-end">
                <div className="flex h-28 w-28 items-center justify-center overflow-hidden rounded-3xl border-4 border-card bg-secondary text-foreground shadow-md sm:h-36 sm:w-36">
                  {profile.avatar ? (
                    <img src={profile.avatar} alt={name} className="h-full w-full object-cover" />
                  ) : (
                    <UserRound className="h-14 w-14 text-muted-foreground" />
                  )}
                </div>
                <div className="pb-2">
                  <h1 className="text-2xl font-extrabold text-foreground sm:text-3xl">{name}</h1>
                  <p className="mt-1 text-sm text-muted-foreground" dir="ltr">@{profile.username}</p>
                  {canManageUsers && (
                    <Link
                      to="/admin-users/$userId"
                      params={{ userId: String(profile.id) }}
                      className="mt-3 inline-flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground transition hover:border-primary hover:bg-primary/5 hover:text-primary"
                    >
                      <Settings2 className="h-4 w-4" />
                      مدیریت کاربر
                    </Link>
                  )}
                </div>
              </div>

              {isOwnProfile && currentUser?.is_blocked && <section role="status" className="mt-6 rounded-2xl border border-destructive/30 bg-destructive/5 p-4"><h2 className="font-bold text-destructive">حساب شما مسدود شده است</h2><p className="mt-2 text-sm text-foreground">در حال حاضر امکان انجام فعالیت در سایت را ندارید.</p>{currentUser.blocked_until && (() => { const end = new Date(currentUser.blocked_until); const remaining = Math.max(0, end.getTime() - clockNow); const days = Math.floor(remaining / 86_400_000); const hours = Math.floor((remaining % 86_400_000) / 3_600_000); const minutes = Math.floor((remaining % 3_600_000) / 60_000); const number = (value: number) => new Intl.NumberFormat("fa-IR").format(value); const duration = [days ? `${number(days)} روز` : "", hours ? `${number(hours)} ساعت` : "", `${number(minutes)} دقیقه`].filter(Boolean).join(" و "); return <p className="mt-2 text-sm text-muted-foreground">پایان مسدودیت: {new Intl.DateTimeFormat("fa-IR-u-ca-persian", { dateStyle: "full", timeStyle: "short" }).format(end)}{remaining > 0 ? ` · ${duration} مانده` : " · زمان مسدودیت به پایان رسیده است"}</p>; })()}{currentUser.block_reason && <p className="mt-2 text-sm text-muted-foreground">دلیل: {currentUser.block_reason}</p>}</section>}

              <section className="mt-8 border-t border-border pt-6">
                <h2 className="text-sm font-bold text-foreground">درباره من</h2>
                <p className="mt-3 whitespace-pre-wrap text-sm leading-8 text-muted-foreground">
                  {profile.about_user?.trim() || "این کاربر هنوز بیوگرافی‌ای ثبت نکرده است."}
                </p>
              </section>

              <div className="mt-8 flex items-center gap-2 border-t border-border pt-5 text-xs text-muted-foreground">
                <CalendarDays className="h-4 w-4" />
                صفحه عمومی کاربر
              </div>
            </div>
          </article>
          {isOwnProfile && (
            <section className="mt-6 space-y-6">
              <div className="grid gap-3 sm:grid-cols-3">
                <Link to="/edit-profile" className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 transition hover:border-primary/40 hover:bg-primary/5">
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary"><PencilLine className="h-5 w-5" /></span>
                  <span><span className="block text-sm font-bold">ویرایش اطلاعات کاربری</span><span className="mt-1 block text-xs text-muted-foreground">نام، تصویر و بایو</span></span>
                </Link>
                <div className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 transition hover:border-primary/40 hover:bg-primary/5">
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-sky-500/10 text-sky-600"><Package className="h-5 w-5" /></span>
                  <span><span className="block text-sm font-bold">سفارش‌های من</span><span className="mt-1 block text-xs text-muted-foreground">{ordersQuery.data?.length ?? 0} سفارش</span></span>
                </div>
                <div className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 transition hover:border-primary/40 hover:bg-primary/5">
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-rose-500/10 text-rose-500"><Heart className="h-5 w-5" /></span>
                  <span><span className="block text-sm font-bold">علاقه‌مندی‌های من</span><span className="mt-1 block text-xs text-muted-foreground">{favorites.length} محصول</span></span>
                </div>
              </div>

            </section>
          )}
          </>
        )}
      </div>
    </div>
  );
}
