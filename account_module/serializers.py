from rest_framework import serializers
from account_module.models import User


class UserSerializer(serializers.ModelSerializer):
    avatar = serializers.ImageField(required=False, allow_null=True)
    is_blocked = serializers.BooleanField(source="is_currently_blocked", read_only=True)
    class Meta:
        model = User
        fields = ("id", "username", "email", "first_name", "last_name", "avatar", "about_user", "is_blocked", "blocked_until", "block_reason")
        read_only_fields = ("id", "email", "is_blocked", "blocked_until", "block_reason")

    def validate_username(self, value):
        query = User.objects.filter(username__iexact=value).exclude(pk=self.instance.pk if self.instance else None)
        if query.exists():
            raise serializers.ValidationError("این نام کاربری قبلاً استفاده شده است.")
        return value


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, trim_whitespace=False)

    class Meta:
        model = User
        fields = ("username", "email", "password", "first_name", "last_name")

    def validate_username(self, value):
        if User.objects.filter(username__iexact=value).exists():
            raise serializers.ValidationError("این نام کاربری قبلاً استفاده شده است.")
        return value

    def validate_email(self, value):
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError("این ایمیل قبلاً استفاده شده است.")
        return value

    def create(self, validated_data):
        return User.objects.create_user(**validated_data)


class PublicUserSerializer(serializers.ModelSerializer):
    avatar = serializers.ImageField(read_only=True)

    class Meta:
        model = User
        fields = ("id", "username", "first_name", "last_name", "avatar", "about_user")
        read_only_fields = fields
