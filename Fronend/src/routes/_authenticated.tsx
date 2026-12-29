import { createFileRoute, Link, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import { FileText, MessageSquare, Tags, Users, Plus, LayoutDashboard, Flag, Package, FolderTree, SlidersHorizontal, ShoppingBag } from "lucide-react";
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { getArticleCmsCapabilities } from "@/lib/shop/api";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/_authenticated")({
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { isAuthenticated, isLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const isAdminRoute = location.pathname.startsWith("/admin-");
  const capabilities = useQuery({
    queryKey: ["cms", "capabilities"],
    queryFn: () => getArticleCmsCapabilities(),
    enabled: isAuthenticated && isAdminRoute,
    staleTime: 60_000,
    retry: 2,
    refetchOnWindowFocus: false,
  });
  const permissions = capabilities.data?.permissions;
  const isCommentsRoute = location.pathname === "/admin-comments";
  const isCommentReportsRoute = location.pathname === "/admin-comment-reports";
  const isTaxonomyRoute = location.pathname === "/admin-taxonomies";
  const isUsersRoute = location.pathname.startsWith("/admin-users");
  const isProductsRoute = location.pathname === "/admin-products";
  const isEditorRoute = location.pathname.startsWith("/admin-article-editor/");
  const isNewArticle = location.pathname.endsWith("/new");
  const canAccessAdmin = !isAdminRoute || (
    (isCommentsRoute || isCommentReportsRoute) ? !!permissions?.moderate_comments :
    isUsersRoute ? !!permissions?.manage_roles :
    isProductsRoute ? !!permissions?.is_admin :
    isTaxonomyRoute ? !!permissions?.view_all :
    isEditorRoute ? (isNewArticle ? !!permissions?.create : !!permissions?.edit_own) :
    !!(permissions?.is_admin || permissions?.create || permissions?.edit_own || permissions?.view_all || permissions?.manage_roles)
  );

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      navigate({ to: "/login", search: { redirect: location.href }, replace: true });
    }
  }, [isAuthenticated, isLoading, navigate, location.href]);

  useEffect(() => {
    if (!isLoading && isAuthenticated && isAdminRoute && !capabilities.isLoading && capabilities.data && !canAccessAdmin) {
      navigate({ to: "/", replace: true });
    }
  }, [isLoading, isAuthenticated, isAdminRoute, capabilities.isLoading, capabilities.data, canAccessAdmin, navigate]);

  if (isLoading || !isAuthenticated || (isAdminRoute && (capabilities.isLoading || (!capabilities.data && !capabilities.isError) || (!capabilities.isError && !canAccessAdmin)))) {
    return (
      <div className="container-shop flex min-h-[50vh] items-center justify-center" dir="rtl">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  if (isAdminRoute && capabilities.isError) {
    return <div dir="rtl" className="container-shop flex min-h-[50vh] items-center justify-center text-sm text-destructive">بررسی سطح دسترسی پنل مدیریت ناموفق بود. لطفاً دوباره وارد شوید.</div>;
  }

  if (!isAdminRoute) return <Outlet />;

  const canManageArticles = !!(permissions?.create || permissions?.edit_own || permissions?.view_all);
  const isActive = (path: string) => location.pathname === path || location.pathname.startsWith(path + "/");
  const navClass = (active: boolean) =>
    `flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition-colors ${active ? "text-primary" : "text-muted-foreground hover:text-primary"}`;

  return (
    <div dir="rtl" className="flex min-h-screen bg-background">
      <aside className="fixed right-0 top-[120px] z-40 hidden h-[calc(100dvh-120px)] w-64 shrink-0 flex-col overflow-y-auto overscroll-contain border-l border-border bg-card px-4 py-6 lg:flex">
        <Link to="/admin-articles" className="mb-3 flex items-center gap-3 px-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary"><LayoutDashboard className="h-5 w-5" /></span>
          <span className="text-lg font-extrabold tracking-tight">پنل مدیریت</span>
        </Link>
        <nav className="flex flex-col gap-1.5">
          {canManageArticles && <div className="px-4 pb-1 pt-3 text-xs font-semibold text-muted-foreground">محتوا و مقاله‌ها</div>}
          {canManageArticles && <Link to="/admin-articles" className={navClass(isActive("/admin-articles") || isActive("/admin-article-editor"))}><FileText className="h-4 w-4 shrink-0" /> فهرست مقاله‌ها</Link>}
          {!!permissions?.create && <Link to="/admin-article-editor/$articleId" params={{ articleId: "new" }} className={navClass(location.pathname === "/admin-article-editor/new")}><Plus className="h-4 w-4 shrink-0" /> ایجاد مقاله جدید</Link>}
          {!!permissions?.moderate_comments && <>
            <Link to="/admin-comments" className={navClass(isActive("/admin-comments"))}><MessageSquare className="h-4 w-4 shrink-0" /> مدیریت دیدگاه‌ها</Link>
            <Link to="/admin-comment-reports" className={navClass(isActive("/admin-comment-reports"))}><Flag className="h-4 w-4 shrink-0" /> گزارش‌های دیدگاه</Link>
          </>}
          {!!permissions?.view_all && <Link to="/admin-taxonomies" className={navClass(isActive("/admin-taxonomies"))}><Tags className="h-4 w-4 shrink-0" /> مدیریت برچسب‌ها و دسته‌بندی‌ها</Link>}
          {!!permissions?.manage_roles && <Link to="/admin-users" className={navClass(isActive("/admin-users"))}><Users className="h-4 w-4 shrink-0" /> مدیریت کاربران</Link>}
          {!!(permissions?.manage_roles || permissions?.is_admin) && <Link to="/admin-customer-insights" className={navClass(isActive("/admin-customer-insights"))}><ShoppingBag className="h-4 w-4 shrink-0" /> سفارش‌ها و ارزش مشتری</Link>}
          {!!permissions?.is_admin && <div className="my-3 border-t border-border" />}
          {!!permissions?.is_admin && <div className="px-4 pb-1 pt-1 text-xs font-semibold text-muted-foreground">فروشگاه</div>}
          {!!permissions?.is_admin && <Link to="/admin-products" className={navClass(isActive("/admin-products"))}><Package className="h-4 w-4 shrink-0" /> مدیریت محصولات</Link>}
          {!!permissions?.is_admin && <Link to="/admin-product-comments" className={navClass(isActive("/admin-product-comments"))}><MessageSquare className="h-4 w-4 shrink-0" /> نظرات محصولات</Link>}
          {!!permissions?.is_admin && <Link to="/admin-product-comment-reports" className={navClass(isActive("/admin-product-comment-reports"))}><Flag className="h-4 w-4 shrink-0" /> گزارش نظرات محصولات</Link>}
          {!!permissions?.is_admin && <Link to="/admin-category-manager" className={navClass(isActive("/admin-category-manager"))}><FolderTree className="h-4 w-4 shrink-0" /> مدیریت دسته‌بندی‌ها</Link>}
          {!!permissions?.is_admin && <Link to="/admin-attributes" className={navClass(isActive("/admin-attributes"))}><SlidersHorizontal className="h-4 w-4 shrink-0" /> مدیریت ویژگی‌ها</Link>}
        </nav>
      </aside>

      <div className="min-w-0 flex-1 lg:mr-64">
        <div className="sticky top-0 z-30 border-b border-border bg-card/95 px-3 py-2 backdrop-blur lg:hidden">
          <div className="mb-2 flex items-center gap-2 px-1 text-sm font-bold"><LayoutDashboard className="h-4 w-4 text-primary" /> پنل مدیریت</div>
          <nav className="flex gap-1 overflow-x-auto pb-1">
            {canManageArticles && <span className="shrink-0 px-2 py-2 text-[10px] font-semibold text-muted-foreground">مقالات</span>}
            {canManageArticles && <Link to="/admin-articles" className={`shrink-0 rounded-lg px-3 py-2 text-xs font-medium ${isActive("/admin-articles") || isActive("/admin-article-editor") ? "text-primary" : "text-muted-foreground hover:text-primary"}`}>فهرست مقاله‌ها</Link>}
            {!!permissions?.create && <Link to="/admin-article-editor/$articleId" params={{ articleId: "new" }} className={`shrink-0 rounded-lg px-3 py-2 text-xs font-medium ${location.pathname === "/admin-article-editor/new" ? "text-primary" : "text-muted-foreground hover:text-primary"}`}>مقاله جدید</Link>}
            {!!permissions?.moderate_comments && <>
              <Link to="/admin-comments" className={`shrink-0 rounded-lg px-3 py-2 text-xs font-medium ${isActive("/admin-comments") ? "text-primary" : "text-muted-foreground hover:text-primary"}`}>دیدگاه‌ها</Link>
              <Link to="/admin-comment-reports" className={`shrink-0 rounded-lg px-3 py-2 text-xs font-medium ${isActive("/admin-comment-reports") ? "text-primary" : "text-muted-foreground hover:text-primary"}`}>گزارش‌ها</Link>
            </>}
            {!!permissions?.view_all && <Link to="/admin-taxonomies" className={`shrink-0 rounded-lg px-3 py-2 text-xs font-medium ${isActive("/admin-taxonomies") ? "text-primary" : "text-muted-foreground hover:text-primary"}`}>برچسب‌ها و دسته‌بندی‌ها</Link>}
            {!!permissions?.manage_roles && <Link to="/admin-users" className={`shrink-0 rounded-lg px-3 py-2 text-xs font-medium ${isActive("/admin-users") ? "text-primary" : "text-muted-foreground hover:text-primary"}`}>کاربران</Link>}
            {!!(permissions?.manage_roles || permissions?.is_admin) && <Link to="/admin-customer-insights" className={`shrink-0 rounded-lg px-3 py-2 text-xs font-medium ${isActive("/admin-customer-insights") ? "text-primary" : "text-muted-foreground hover:text-primary"}`}>ارزش مشتری</Link>}
            {!!permissions?.is_admin && <span className="shrink-0 px-2 py-2 text-[10px] font-semibold text-muted-foreground">فروشگاه</span>}
            {!!permissions?.is_admin && <Link to="/admin-products" className={`shrink-0 rounded-lg px-3 py-2 text-xs font-medium ${isActive("/admin-products") ? "text-primary" : "text-muted-foreground hover:text-primary"}`}>محصولات</Link>}
            {!!permissions?.is_admin && <Link to="/admin-product-comments" className={`shrink-0 rounded-lg px-3 py-2 text-xs font-medium ${isActive("/admin-product-comments") ? "text-primary" : "text-muted-foreground hover:text-primary"}`}>نظرات محصولات</Link>}
            {!!permissions?.is_admin && <Link to="/admin-product-comment-reports" className={`shrink-0 rounded-lg px-3 py-2 text-xs font-medium ${isActive("/admin-product-comment-reports") ? "text-primary" : "text-muted-foreground hover:text-primary"}`}>گزارش نظرات محصولات</Link>}
            {!!permissions?.is_admin && <Link to="/admin-category-manager" className={`shrink-0 rounded-lg px-3 py-2 text-xs font-medium ${isActive("/admin-category-manager") ? "text-primary" : "text-muted-foreground hover:text-primary"}`}>دسته‌بندی‌ها</Link>}
            {!!permissions?.is_admin && <Link to="/admin-attributes" className={`shrink-0 rounded-lg px-3 py-2 text-xs font-medium ${isActive("/admin-attributes") ? "text-primary" : "text-muted-foreground hover:text-primary"}`}>ویژگی‌ها</Link>}
          </nav>
        </div>
        <Outlet />
      </div>
    </div>
  );
}
