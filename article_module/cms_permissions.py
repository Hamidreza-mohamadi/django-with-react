from django.contrib.auth.models import Permission


CONTENT_MANAGER_GROUP_NAME = "مدیر محتوا"
CONTENT_MANAGER_ACCESS_PERMISSION_CODENAMES = (
    "manage_article_roles",
    "moderate_article_comments",
)


def _content_manager_permissions():
    return Permission.objects.filter(
        content_type__app_label="article_module",
        codename__in=CONTENT_MANAGER_ACCESS_PERMISSION_CODENAMES,
    )


def grant_content_manager_access(user):
    user.user_permissions.add(*_content_manager_permissions())


def revoke_content_manager_access(user):
    user.user_permissions.remove(*_content_manager_permissions())
