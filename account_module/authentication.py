from rest_framework.exceptions import AuthenticationFailed, PermissionDenied
from rest_framework_simplejwt.authentication import JWTAuthentication


class VersionedJWTAuthentication(JWTAuthentication):
    def authenticate(self, request):
        result = super().authenticate(request)
        if result is None:
            return None
        user, validated_token = result
        allowed_blocked_writes = {
            "/api/v1/auth/edit-profile/",
            "/api/v1/auth/change-pass/",
            "/api/v1/auth/logout/",
            "/api/v1/auth/token/refresh/",
            "/api/v1/products/favorites/",
            "/api/v1/articles/comments/",
            "/api/token/refresh/",
        }
        if (
            request.method not in ("GET", "HEAD", "OPTIONS")
            and request.path not in allowed_blocked_writes
            and not request.path.startswith("/api/v1/articles/comments/")
            and user.is_currently_blocked
        ):
            message = "حساب شما امکان انجام فعالیت را ندارد."
            if user.blocked_until:
                message += f" این محدودیت تا {user.blocked_until.isoformat()} ادامه دارد."
            if user.block_reason:
                message += f" دلیل: {user.block_reason}"
            raise PermissionDenied(message)
        return user, validated_token

    def get_user(self, validated_token):
        user = super().get_user(validated_token)
        token_version = validated_token.get("auth_version", 0)
        if token_version != user.auth_token_version:
            raise AuthenticationFailed("نشست شما لغو شده است. دوباره وارد شوید.")
        return user
