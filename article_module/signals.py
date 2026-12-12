from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group, Permission
from django.db.models.signals import m2m_changed
from django.dispatch import receiver


CONTENT_MANAGER_GROUP_NAME = "مدیر محتوا"
CONTENT_MANAGER_ACCESS_PERMISSIONS = (
    "manage_article_roles",
    "moderate_article_comments",
)


def _content_manager_permissions():
    return Permission.objects.filter(
        content_type__app_label="article_module",
        codename__in=CONTENT_MANAGER_ACCESS_PERMISSIONS,
    )


@receiver(m2m_changed, sender=get_user_model().groups.through)
def sync_content_manager_access(sender, instance, action, reverse, model, pk_set, **kwargs):
    if reverse:
        return

    if action == "pre_clear":
        instance._had_content_manager_before_group_clear = instance.groups.filter(
            name=CONTENT_MANAGER_GROUP_NAME
        ).exists()
        return

    if action == "post_add" and pk_set:
        manager_id = Group.objects.filter(name=CONTENT_MANAGER_GROUP_NAME).values_list("pk", flat=True).first()
        if manager_id in pk_set:
            instance.user_permissions.add(*_content_manager_permissions())
        return

    if action == "post_remove" and pk_set:
        removed_manager = Group.objects.filter(name=CONTENT_MANAGER_GROUP_NAME, pk__in=pk_set).exists()
        if removed_manager:
            instance.user_permissions.remove(*_content_manager_permissions())
        return

    if action == "post_clear":
        had_manager = getattr(instance, "_had_content_manager_before_group_clear", False)
        if hasattr(instance, "_had_content_manager_before_group_clear"):
            delattr(instance, "_had_content_manager_before_group_clear")
        if had_manager:
            instance.user_permissions.remove(*_content_manager_permissions())
