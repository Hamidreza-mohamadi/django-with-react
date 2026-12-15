import { createFileRoute, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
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
  const isTaxonomyRoute = location.pathname === "/admin-taxonomies";
  const isUsersRoute = location.pathname.startsWith("/admin-users");
  const isEditorRoute = location.pathname.startsWith("/admin-article-editor/");
  const isNewArticle = location.pathname.endsWith("/new");
  const canAccessAdmin = !isAdminRoute || (
    isCommentsRoute ? !!permissions?.moderate_comments :
    isUsersRoute ? !!permissions?.manage_roles :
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

  return <Outlet />;
}
