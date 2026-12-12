from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.db.models.signals import m2m_changed
from django.db import models
from django.dispatch import receiver

from .cms_permissions import CONTENT_MANAGER_GROUP_NAME, grant_content_manager_access, revoke_content_manager_access


@receiver(m2m_changed, sender=get_user_model().groups.through)
def sync_content_manager_access(sender, instance, action, reverse, model, pk_set, **kwargs):
    # User.groups.add/remove (forward relation)
    if not reverse:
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
        return

    # Group.user_set.add/remove (reverse relation), e.g. editing users from Django Group admin.
    if not isinstance(instance, Group) or instance.name != CONTENT_MANAGER_GROUP_NAME:
        return

    if action == "pre_clear":
        instance._users_with_content_manager_before_clear = list(
            model.objects.filter(groups=instance).values_list("pk", flat=True)
        )
        return

    if action == "post_add" and pk_set:
        for user in model.objects.filter(pk__in=pk_set):
            grant_content_manager_access(user)
        return

    if action == "post_remove" and pk_set:
        for user in model.objects.filter(pk__in=pk_set):
            revoke_content_manager_access(user)
        return

    if action == "post_clear":
        previous_user_ids = getattr(instance, "_users_with_content_manager_before_clear", [])
        if hasattr(instance, "_users_with_content_manager_before_clear"):
            delattr(instance, "_users_with_content_manager_before_clear")
        for user in model.objects.filter(pk__in=previous_user_ids):
            revoke_content_manager_access(user)


@receiver(models.signals.post_save, sender=get_user_model())
def ensure_content_manager_access_after_user_save(sender, instance, **kwargs):
    # Django Admin saves the User before saving its many-to-many fields.
    # This also repairs permissions for existing manager-group members when
    # their user record is saved again, even if the group selection did not change.
    if instance.groups.filter(name=CONTENT_MANAGER_GROUP_NAME).exists():
        grant_content_manager_access(instance)
