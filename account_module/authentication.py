from rest_framework.exceptions import AuthenticationFailed
from rest_framework_simplejwt.authentication import JWTAuthentication


class VersionedJWTAuthentication(JWTAuthentication):
    def get_user(self, validated_token):
        user = super().get_user(validated_token)
        token_version = validated_token.get("auth_version", 0)
        if token_version != user.auth_token_version:
            raise AuthenticationFailed("نشست شما لغو شده است. دوباره وارد شوید.")
        return user
