from django.http import HttpResponseForbidden, JsonResponse


class BlockedUserActivityMiddleware:
    """Blocks write actions for session-authenticated blocked users (e.g. Django Admin)."""

    ALLOWED_WRITES = {
        "/api/v1/auth/edit-profile/",
        "/api/v1/auth/change-pass/",
        "/api/v1/auth/logout/",
        "/api/v1/products/favorites/",
        "/api/v1/articles/comments/",
        "/admin/logout/",
    }
    SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        user = getattr(request, "user", None)
        if (
            user is not None
            and user.is_authenticated
            and user.is_currently_blocked
            and request.method not in self.SAFE_METHODS
            and request.path not in self.ALLOWED_WRITES
            and not request.path.startswith("/api/v1/articles/comments/")
        ):
            message = "حساب شما امکان انجام فعالیت را ندارد."
            if user.blocked_until:
                message += f" این محدودیت تا {user.blocked_until.isoformat()} ادامه دارد."
            if user.block_reason:
                message += f" دلیل: {user.block_reason}"
            if request.path.startswith("/api/"):
                return JsonResponse({"detail": message}, status=403)
            return HttpResponseForbidden(message)
        return self.get_response(request)
