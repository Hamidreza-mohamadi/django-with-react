from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.db.models.signals import m2m_changed
from django.dispatch import receiver

from .cms_permissions import CONTENT_MANAGER_GROUP_NAME, grant_content_manager_access, revoke_content_manager_access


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
            grant_content_manager_access(instance)
        return

    if action == "post_remove" and pk_set:
        removed_manager = Group.objects.filter(name=CONTENT_MANAGER_GROUP_NAME, pk__in=pk_set).exists()
        if removed_manager:
            revoke_content_manager_access(instance)
        return

    if action == "post_clear":
        had_manager = getattr(instance, "_had_content_manager_before_group_clear", False)
        if hasattr(instance, "_had_content_manager_before_group_clear"):
            delattr(instance, "_had_content_manager_before_group_clear")
        if had_manager:
            revoke_content_manager_access(instance)
