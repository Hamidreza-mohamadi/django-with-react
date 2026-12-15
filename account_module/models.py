from django.contrib.auth.models import AbstractUser
from django.db import models
from django.utils import timezone


# Create your models here.

class User(AbstractUser):
    avatar = models.ImageField(upload_to='images/users/', blank=True, null=True, verbose_name="آواتار کاربر" )
    auth_token_version = models.PositiveIntegerField(default=0, verbose_name="نسخه اعتبار نشست‌ها")
    activation_code = models.CharField(max_length=200, blank=True, null=True, verbose_name="کد ایمیل فعالسازی", default='')
    about_user = models.TextField(max_length=200 ,verbose_name="درباره کاربر", blank=True, null=True, default='')
    is_blocked = models.BooleanField(default=False, verbose_name="مسدودیت فعالیت")
    blocked_until = models.DateTimeField(blank=True, null=True, verbose_name="پایان مسدودیت")
    block_reason = models.CharField(max_length=500, blank=True, default="", verbose_name="دلیل مسدودیت")

    @property
    def is_currently_blocked(self):
        return self.is_blocked and (self.blocked_until is None or self.blocked_until > timezone.now())

    def __str__(self):
        if self.first_name is not "" and self.last_name is not "":
            return self.get_full_name()
        return self.email

    class Meta:
        verbose_name = 'کاربر'
        verbose_name_plural = 'کاربران'
