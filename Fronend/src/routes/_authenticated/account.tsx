import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/_authenticated/account")({
  component: AccountRedirect,
});

function AccountRedirect() {
  const { user } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (user?.username) {
      navigate({ to: "/users/$username", params: { username: user.username }, replace: true });
    }
  }, [user?.username, navigate]);

  return (
    <div dir="rtl" className="container-shop flex min-h-[50vh] items-center justify-center text-sm text-muted-foreground">
      در حال انتقال به صفحه کاربری شما…
    </div>
  );
}
