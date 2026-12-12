from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as DjangoUserAdmin

from article_module.cms_permissions import (
    CONTENT_MANAGER_GROUP_NAME,
    grant_content_manager_access,
)

from .models import User


@admin.register(User)
class UserAdmin(DjangoUserAdmin):
    search_fields = ("username", "email", "first_name", "last_name")

    def save_related(self, request, form, formsets, change):
        # Django Admin saves the User's many-to-many groups after save_model.
        # Reconcile permissions only after the selected groups are persisted.
        super().save_related(request, form, formsets, change)
        user = form.instance
        if user.groups.filter(name=CONTENT_MANAGER_GROUP_NAME).exists():
            grant_content_manager_access(user)
        else:
            # These two direct permissions are automatic privileges of the
            # Content Manager role; remove them when that role is no longer assigned.
            from article_module.cms_permissions import revoke_content_manager_access

            revoke_content_manager_access(user)
