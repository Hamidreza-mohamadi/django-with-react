from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.contrib.auth.models import Group, Permission
from .cms_permissions import CONTENT_MANAGER_GROUP_NAME, grant_content_manager_access, revoke_content_manager_access
from django.contrib.admin.models import LogEntry, CHANGE
from django.contrib.contenttypes.models import ContentType
from django.db import IntegrityError, transaction
from django.db.models import Count, Prefetch, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import generics, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken

from .models import Article, ArticleCategory, ArticleComment, ArticleCommentReport, ArticleImage, ArticleTag
from .serializers import (
    ArticleCategorySerializer, ArticleCommentCreateSerializer, ArticleCommentModerationSerializer,
    ArticleCommentAdminSerializer, ArticleCommentSerializer, ArticleCommentReportCreateSerializer, ArticleCommentReportAdminSerializer, ArticleImageSerializer, ArticleManagementSerializer,
    ArticleImageUploadSerializer, ArticleSerializer, ArticleTagSerializer,
)


def public_articles():
    now = timezone.now()
    return Article.objects.filter(status=Article.Status.PUBLISHED, published_at__isnull=False, published_at__lte=now).select_related("author").prefetch_related("category", "tags").order_by("-published_at", "-id")


# دسترسی هر نقش شامل تمام قابلیت‌های نقش‌های پایین‌تر است.
# این نگاشت در زمان بررسی مجوز هم اعمال می‌شود تا به اجرای دوباره
# دستور setup_article_roles برای هر کاربر وابسته نباشیم.
CMS_ROLE_PERMISSIONS = {
    "نویسنده": {
        "add_article", "change_article", "view_article",
    },
    "ویراستار": {
        "add_article", "change_article", "view_article",
        "view_all_articles", "publish_article", "review_article",
    },
    "ناشر": {
        "add_article", "change_article", "view_article",
        "view_all_articles", "publish_article", "review_article",
    },
    "مدیر محتوا": {
        "add_article", "change_article", "view_article", "delete_article",
        "view_all_articles", "publish_article", "review_article",
    },
}


def has_cms_perm(user, permission):
    codename = permission.rsplit(".", 1)[-1]
    if user.is_superuser:
        return True
    if not (user.is_staff or user.groups.filter(name__in=CMS_MANAGED_ROLE_NAMES).exists()):
        return False
    if codename in {"manage_article_roles", "moderate_article_comments"}:
        return user.user_permissions.filter(codename=codename, content_type__app_label="article_module").exists()

    inherited = set()
    for role_name in user.groups.values_list("name", flat=True):
        inherited.update(CMS_ROLE_PERMISSIONS.get(role_name, set()))

    # Permission-based inheritance also covers users whose role was assigned
    # through individual Django permissions instead of a named CMS group.
    if user.has_perm("article_module.review_article"):
        inherited.update({
            "add_article", "change_article", "view_article",
            "view_all_articles", "publish_article", "review_article",
        })
    if user.has_perm("article_module.publish_article"):
        inherited.update({
            "add_article", "change_article", "view_article",
            "view_all_articles", "publish_article", "review_article",
        })
    # دسترسی مدیریت کاربران و دیدگاه‌ها مستقل از نقش محتوایی است.

    # حذف مقاله‌های منتشرشده/بایگانی‌شده فقط برای مدیر محتواست.
    if codename == "delete_article":
        return "مدیر محتوا" in user.groups.values_list("name", flat=True)
    # مدیریت دیدگاه‌ها فقط با مجوز مستقل مدیریت دیدگاه‌ها انجام می‌شود.
    if codename == "moderate_article_comments":
        return user.user_permissions.filter(codename="moderate_article_comments", content_type__app_label="article_module").exists()

    django_permission = permission if "." in permission else f"article_module.{codename}"
    return codename in inherited or user.has_perm(django_permission)


def require_perm(user, permission):
    if not has_cms_perm(user, permission):
        raise PermissionDenied("شما مجوز انجام این عملیات را ندارید.")


def managed_article_or_404(user, pk):
    queryset = Article.objects.select_related("author")
    if not (has_cms_perm(user, "view_all_articles")):
        queryset = queryset.filter(author=user)
    return get_object_or_404(queryset, pk=pk)


class ArticleCapabilitiesView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user
        permissions = {
            "create": has_cms_perm(user, "add_article"),
            "edit_own": has_cms_perm(user, "change_article"),
            "view_all": user.is_superuser or has_cms_perm(user, "view_all_articles"),
            "publish": has_cms_perm(user, "publish_article"),
            "review": has_cms_perm(user, "review_article"),
            "delete": has_cms_perm(user, "delete_article"),
            "moderate_comments": has_cms_perm(user, "moderate_article_comments"),
            "manage_roles": has_cms_perm(user, "manage_article_roles"),
            "is_superuser": user.is_superuser,
            "is_admin": user.is_staff or user.groups.filter(name__in=CMS_MANAGED_ROLE_NAMES).exists(),
        }
        return Response({"permissions": permissions, "groups": list(user.groups.values_list("name", flat=True))})


CMS_MANAGED_ROLE_NAMES = tuple(CMS_ROLE_PERMISSIONS.keys())
REMOVED_CMS_ROLE_NAMES = ("ناظر کامنت‌ها",)


def _require_role_management(user):
    require_perm(user, "article_module.manage_article_roles")


def _cms_user_payload(user):
    effective_permission_codes = (
        "add_article", "change_article", "view_article", "view_all_articles",
        "publish_article", "review_article", "delete_article",
        "moderate_article_comments", "manage_article_roles",
    )
    return {
        "id": user.pk,
        "username": user.get_username(),
        "email": user.email,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "is_active": user.is_active,
        "is_blocked": user.is_currently_blocked,
        "blocked_until": user.blocked_until,
        "block_reason": user.block_reason,
        "is_admin": user.is_staff or user.groups.filter(name__in=CMS_MANAGED_ROLE_NAMES).exists(),
        "is_superuser": user.is_superuser,
        "manage_users": user.user_permissions.filter(codename="manage_article_roles", content_type__app_label="article_module").exists(),
        "manage_comments": user.user_permissions.filter(codename="moderate_article_comments", content_type__app_label="article_module").exists(),
        "date_joined": user.date_joined,
        "last_login": user.last_login,
        "groups": list(user.groups.filter(name__in=CMS_MANAGED_ROLE_NAMES).values("id", "name")),
        "permissions": list(user.user_permissions.filter(content_type__app_label="article_module").values("id", "codename", "name")),
        "effective_permissions": [
            code for code in effective_permission_codes
            if has_cms_perm(user, f"article_module.{code}")
        ],
    }


def _revoke_user_refresh_tokens(user):
    # Incrementing the version invalidates already-issued access tokens too.
    user.auth_token_version += 1
    user.save(update_fields=["auth_token_version"])
    for token in OutstandingToken.objects.filter(user=user).iterator():
        BlacklistedToken.objects.get_or_create(token=token)


class CmsUserPagination(PageNumberPagination):
    page_size = 5
    page_size_query_param = "page_size"
    max_page_size = 5


class CmsUserHistoryPagination(PageNumberPagination):
    page_size = 5
    page_size_query_param = "page_size"
    max_page_size = 5


class ArticleCmsUserManagementView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        _require_role_management(request.user)
        User = get_user_model()
        query = User.objects.all().prefetch_related("groups", "user_permissions").order_by("-date_joined", "-id")
        search = request.query_params.get("search", "").strip()
        if search:
            query = query.filter(
                Q(username__icontains=search) | Q(email__icontains=search)
                | Q(first_name__icontains=search) | Q(last_name__icontains=search)
            )
        selected_role = request.query_params.get("role", "ordinary")
        roles = list(Group.objects.filter(name__in=CMS_MANAGED_ROLE_NAMES).order_by("id").values("id", "name"))
        if selected_role == "superuser":
            query = query.filter(is_superuser=True)
        elif selected_role == "admin":
            query = query.filter(is_staff=True, is_superuser=False).exclude(groups__name__in=CMS_MANAGED_ROLE_NAMES)
        elif selected_role == "ordinary":
            query = query.filter(is_staff=False, is_superuser=False).exclude(groups__name__in=CMS_MANAGED_ROLE_NAMES)
        elif selected_role == "blocked":
            query = query.filter(is_blocked=True).filter(Q(blocked_until__isnull=True) | Q(blocked_until__gt=timezone.now()))
        elif selected_role == "inactive":
            query = query.filter(is_active=False)
        else:
            role = next((item for item in roles if str(item["id"]) == selected_role), None)
            if role is None:
                raise ValidationError({"role": "گروه کاربران درخواستی معتبر نیست."})
            query = query.filter(groups__id=role["id"], is_superuser=False)
        query = query.distinct()
        paginator = CmsUserPagination()
        page = paginator.paginate_queryset(query, request, view=self)
        response = paginator.get_paginated_response([_cms_user_payload(user) for user in page])
        response.data["roles"] = roles
        response.data["role"] = selected_role
        return response


class ArticleCmsUserManagementDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        _require_role_management(request.user)
        User = get_user_model()
        target = get_object_or_404(User.objects.prefetch_related("groups", "user_permissions"), pk=pk)
        content_type = ContentType.objects.get_for_model(target)
        history = LogEntry.objects.filter(
            content_type=content_type, object_id=str(target.pk)
        ).select_related("user").order_by("-action_time", "-id")
        history_paginator = CmsUserHistoryPagination()
        history_page = history_paginator.paginate_queryset(history, request, view=self)
        history_response = history_paginator.get_paginated_response([{
            "id": item.pk, "actor": item.user.get_username(),
            "action": item.get_action_flag_display(),
            "message": item.get_change_message(), "created_at": item.action_time,
        } for item in history_page])
        return Response({
            "user": _cms_user_payload(target),
            "history": history_response.data,
        })

    @transaction.atomic
    def patch(self, request, pk):
        _require_role_management(request.user)
        User = get_user_model()
        target = get_object_or_404(User.objects.select_for_update().prefetch_related("groups"), pk=pk)

        requester_is_content_manager = request.user.groups.filter(name=CONTENT_MANAGER_GROUP_NAME).exists()
        target_is_content_manager = target.groups.filter(name=CONTENT_MANAGER_GROUP_NAME).exists()
        if target.is_superuser and not request.user.is_superuser:
            raise PermissionDenied("حساب مدیرکل سیستم فقط توسط مدیرکل قابل تغییر است.")
        if requester_is_content_manager and target_is_content_manager and target.pk != request.user.pk and not request.user.is_superuser:
            raise PermissionDenied("مدیر محتوا اجازه ویرایش حساب مدیر محتوای دیگر را ندارد.")
        previous_role_names = set(target.groups.filter(name__in=CMS_MANAGED_ROLE_NAMES).values_list("name", flat=True))
        protected_self_fields = (
            "email", "is_active", "is_admin", "groups", "role", "permissions",
            "is_superuser", "manage_users", "manage_comments", "revoke_sessions",
            "is_blocked", "blocked_until", "block_reason",
        )
        if target.pk == request.user.pk and not request.user.is_superuser and any(key in request.data for key in protected_self_fields):
            raise ValidationError("در حساب خودتان فقط تغییر نام، نام خانوادگی و رمز عبور مجاز است.")

        changes = []
        sessions_revoked = False

        for field in ("first_name", "last_name", "email"):
            if field in request.data:
                value = request.data[field]
                if not isinstance(value, str):
                    raise ValidationError({field: "مقدار باید متن باشد."})
                value = value.strip()
                if field == "email" and value:
                    if User.objects.exclude(pk=target.pk).filter(email__iexact=value).exists():
                        raise ValidationError({"email": "این ایمیل قبلاً برای کاربر دیگری ثبت شده است."})
                if getattr(target, field) != value:
                    setattr(target, field, value)
                    changes.append({"first_name": "نام", "last_name": "نام خانوادگی", "email": "ایمیل"}[field] + " تغییر کرد")
        if any(field in request.data for field in ("first_name", "last_name", "email")):
            target.save(update_fields=["first_name", "last_name", "email"])
        if "new_password" in request.data:
            if not request.user.is_superuser and target.is_superuser:
                raise PermissionDenied("تغییر رمز مدیرکل فقط توسط مدیرکل سیستم مجاز است.")
            new_password = request.data["new_password"]
            if not isinstance(new_password, str) or not new_password:
                raise ValidationError({"new_password": "رمز عبور جدید را وارد کنید."})
            try:
                validate_password(new_password, user=target)
            except DjangoValidationError as exc:
                raise ValidationError({"new_password": exc.messages})
            target.set_password(new_password)
            target.save(update_fields=["password"])
            _revoke_user_refresh_tokens(target)
            sessions_revoked = True
            changes.append("رمز عبور کاربر تغییر کرد و نشست‌های قبلی لغو شد")

        if "is_admin" in request.data:
            value = request.data["is_admin"]
            if not isinstance(value, bool):
                raise ValidationError({"is_admin": "مقدار باید true یا false باشد."})
            if target.is_superuser and not request.user.is_superuser:
                raise PermissionDenied("تغییر وضعیت مدیرکل فقط توسط مدیرکل سیستم مجاز است.")
            if target.is_staff != value:
                target.is_staff = value
                target.save(update_fields=["is_staff"])
                changes.append("دسترسی ادمین " + ("فعال شد" if value else "لغو شد"))
            if not value:
                target.groups.remove(*Group.objects.filter(name__in=(*CMS_MANAGED_ROLE_NAMES, *REMOVED_CMS_ROLE_NAMES)))
                target.user_permissions.remove(*Permission.objects.filter(
                    content_type__app_label="article_module",
                    codename__in=["manage_article_roles", "moderate_article_comments"],
                ))

        for field, codename, label in (
            ("manage_users", "manage_article_roles", "مدیریت کاربران"),
            ("manage_comments", "moderate_article_comments", "مدیریت دیدگاه‌ها"),
        ):
            if field in request.data:
                value = request.data[field]
                if not isinstance(value, bool):
                    raise ValidationError({field: "مقدار باید true یا false باشد."})
                if value and not target.is_staff:
                    raise ValidationError({field: "ابتدا دسترسی ادمین را فعال کنید."})
                permission = Permission.objects.filter(
                    content_type__app_label="article_module", codename=codename
                ).first()
                if permission is None:
                    raise ValidationError({field: "مجوز مربوطه در سیستم تعریف نشده است."})
                if value:
                    target.user_permissions.add(permission)
                else:
                    target.user_permissions.remove(permission)
                changes.append(f"دسترسی {label} " + ("فعال شد" if value else "لغو شد"))

        if "is_superuser" in request.data:
            if not request.user.is_superuser:
                raise PermissionDenied("تغییر دسترسی مدیرکل فقط توسط مدیرکل سیستم مجاز است.")
            value = request.data["is_superuser"]
            if not isinstance(value, bool):
                raise ValidationError({"is_superuser": "مقدار باید true یا false باشد."})
            if target.is_superuser != value:
                target.is_superuser = value
                target.save(update_fields=["is_superuser"])
                changes.append("دسترسی مدیرکل سیستم " + ("فعال شد" if value else "لغو شد"))

        if any(field in request.data for field in ("is_blocked", "blocked_until", "block_reason")):
            if target.pk == request.user.pk:
                raise ValidationError("نمی‌توانید حساب خودتان را مسدود کنید.")
            blocked = request.data.get("is_blocked", target.is_blocked)
            if not isinstance(blocked, bool):
                raise ValidationError({"is_blocked": "مقدار باید true یا false باشد."})
            until_value = request.data.get("blocked_until", target.blocked_until)
            if isinstance(until_value, str):
                until_value = parse_datetime(until_value)
                if until_value is None:
                    raise ValidationError({"blocked_until": "تاریخ و ساعت پایان معتبر نیست."})
                if timezone.is_naive(until_value):
                    until_value = timezone.make_aware(until_value, timezone.get_current_timezone())
            if until_value == "":
                until_value = None
            if blocked and until_value is not None and until_value <= timezone.now():
                raise ValidationError({"blocked_until": "زمان پایان مسدودیت باید در آینده باشد."})
            reason = request.data.get("block_reason", target.block_reason)
            if not isinstance(reason, str) or len(reason) > 500:
                raise ValidationError({"block_reason": "دلیل مسدودیت حداکثر ۵۰۰ نویسه است."})
            changed = (
                target.is_blocked != blocked
                or target.blocked_until != (until_value if blocked else None)
                or target.block_reason != (reason.strip() if blocked else "")
            )
            target.is_blocked = blocked
            target.blocked_until = until_value if blocked else None
            target.block_reason = reason.strip() if blocked else ""
            if changed:
                target.save(update_fields=["is_blocked", "blocked_until", "block_reason"])
                changes.append("مسدودیت فعالیت " + ("فعال شد" if blocked else "لغو شد"))
                # Keep the user signed in: blocked accounts retain read-only access.

        if "is_active" in request.data:
            value = request.data["is_active"]
            if not isinstance(value, bool):
                raise ValidationError({"is_active": "مقدار باید true یا false باشد."})
            if target.is_active != value:
                target.is_active = value
                target.save(update_fields=["is_active"])
                changes.append("وضعیت حساب " + ("فعال شد" if value else "غیرفعال شد"))
                if not value:
                    _revoke_user_refresh_tokens(target)
                    sessions_revoked = True

        if "revoke_sessions" in request.data:
            value = request.data["revoke_sessions"]
            if not isinstance(value, bool):
                raise ValidationError({"revoke_sessions": "مقدار باید true یا false باشد."})
            if value and not sessions_revoked:
                _revoke_user_refresh_tokens(target)
                sessions_revoked = True
                changes.append("تمام نشست‌ها و توکن‌های کاربر لغو شد")

        if "role" in request.data:
            if request.data["role"] not in (None, "") and not target.is_staff:
                raise ValidationError({"role": "برای انتخاب نقش ابتدا دسترسی ادمین را فعال کنید."})
            role_id = request.data["role"]
            if role_id in (None, ""):
                selected = []
            else:
                try:
                    role_id = int(role_id)
                except (TypeError, ValueError):
                    raise ValidationError({"role": "شناسه نقش معتبر نیست."})
                selected = list(Group.objects.filter(pk=role_id, name__in=CMS_MANAGED_ROLE_NAMES))
                if len(selected) != 1:
                    raise ValidationError({"role": "نقش انتخاب‌شده معتبر نیست."})
            current = target.groups.exclude(name__in=(*CMS_MANAGED_ROLE_NAMES, *REMOVED_CMS_ROLE_NAMES))
            target.groups.set(list(current) + selected)
            changes.append("نقش مدیریتی کاربر تغییر کرد")
        elif "groups" in request.data:
            if request.data["groups"] and not target.is_staff:
                raise ValidationError({"groups": "برای انتخاب نقش ابتدا دسترسی ادمین را فعال کنید."})
            role_ids = request.data["groups"]
            if not isinstance(role_ids, list) or len(role_ids) > 1 or any(not str(item).isdigit() for item in role_ids):
                raise ValidationError({"groups": "هر کاربر فقط می‌تواند یک نقش مدیریتی داشته باشد."})
            selected = list(Group.objects.filter(pk__in=role_ids, name__in=CMS_MANAGED_ROLE_NAMES))
            if len(selected) != len(set(role_ids)):
                raise ValidationError({"groups": "نقش انتخاب‌شده معتبر نیست."})
            current = target.groups.exclude(name__in=(*CMS_MANAGED_ROLE_NAMES, *REMOVED_CMS_ROLE_NAMES))
            target.groups.set(list(current) + selected)
            changes.append("نقش مدیریتی کاربر تغییر کرد")

        if "permissions" in request.data:
            permission_ids = request.data["permissions"]
            if not isinstance(permission_ids, list) or any(not str(item).isdigit() for item in permission_ids):
                raise ValidationError({"permissions": "فهرست شناسه مجوزها معتبر نیست."})
            selected_permissions = list(Permission.objects.filter(
                pk__in=permission_ids, content_type__app_label="article_module"
            ))
            if len(selected_permissions) != len(set(permission_ids)):
                raise ValidationError({"permissions": "یکی از مجوزهای انتخاب‌شده معتبر نیست."})
            current = target.user_permissions.exclude(content_type__app_label="article_module")
            target.user_permissions.set(list(current) + selected_permissions)
            changes.append("مجوزهای اختصاصی تغییر کرد")

        current_role_names = set(target.groups.filter(name__in=CMS_MANAGED_ROLE_NAMES).values_list("name", flat=True))
        was_content_manager = CONTENT_MANAGER_GROUP_NAME in previous_role_names
        is_content_manager = CONTENT_MANAGER_GROUP_NAME in current_role_names
        if was_content_manager and not is_content_manager:
            # Demotion from content manager always revokes both independent privileges.
            revoke_content_manager_access(target)
        elif not was_content_manager and is_content_manager:
            # Newly assigned content managers receive both defaults; explicit false values win.
            grant_content_manager_access(target)
            if request.data.get("manage_users") is False:
                target.user_permissions.remove(*Permission.objects.filter(
                    content_type__app_label="article_module", codename="manage_article_roles"
                ))
            if request.data.get("manage_comments") is False:
                target.user_permissions.remove(*Permission.objects.filter(
                    content_type__app_label="article_module", codename="moderate_article_comments"
                ))

        # The independent checkboxes are authoritative. Reconcile the through
        # table directly after every role/group operation so role defaults cannot
        # silently re-grant a permission that was explicitly unchecked.
        for field, codename in (
            ("manage_users", "manage_article_roles"),
            ("manage_comments", "moderate_article_comments"),
        ):
            if field not in request.data:
                continue
            permission = Permission.objects.filter(
                content_type__app_label="article_module", codename=codename
            ).first()
            if permission is None:
                continue
            through = target.user_permissions.through
            relation = through.objects.filter(user_id=target.pk, permission_id=permission.pk)
            if request.data[field] is True:
                through.objects.get_or_create(user_id=target.pk, permission_id=permission.pk)
            elif request.data[field] is False:
                relation.delete()


        if changes:
            content_type = ContentType.objects.get_for_model(target)
            LogEntry.objects.create(
                user=request.user, content_type=content_type, object_id=str(target.pk),
                object_repr=str(target)[:200], action_flag=CHANGE,
                change_message="؛ ".join(changes),
            )
            # Keep only the 20 most recent admin-history entries for this user.
            old_history_ids = list(
                LogEntry.objects.filter(content_type=content_type, object_id=str(target.pk))
                .order_by("-action_time", "-id").values_list("id", flat=True)[20:]
            )
            if old_history_ids:
                LogEntry.objects.filter(id__in=old_history_ids).delete()
        target.refresh_from_db()
        return Response(_cms_user_payload(target))


class ArticlePagination(PageNumberPagination):
    page_size = 10
    page_size_query_param = "page_size"
    max_page_size = 50


class PublicArticleListView(generics.ListAPIView):
    permission_classes = [AllowAny]
    serializer_class = ArticleSerializer
    pagination_class = ArticlePagination

    def get_queryset(self):
        queryset = public_articles()
        params = self.request.query_params
        search = params.get("search")
        if search:
            queryset = queryset.filter(Q(title__icontains=search) | Q(short_description__icontains=search))
        if params.get("category"):
            queryset = queryset.filter(category__slug=params["category"])
        if params.get("tag"):
            queryset = queryset.filter(tags__slug=params["tag"])
        if params.get("author"):
            queryset = queryset.filter(author__username=params["author"])
        ordering = params.get("ordering", "-published_at")
        if ordering not in ("published_at", "-published_at", "title", "-title"):
            raise ValidationError({"ordering": "مرتب‌سازی مجاز نیست."})
        return queryset.order_by(ordering, "-id").distinct()


class LatestArticlesView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        articles = public_articles()[:3]
        return Response(ArticleSerializer(articles, many=True, context={"request": request}).data)


class ArticleDetailGeneric(generics.RetrieveAPIView):
    permission_classes = [AllowAny]
    serializer_class = ArticleSerializer
    lookup_field = "slug"

    def get_queryset(self):
        return public_articles()


class ArticleManagementListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not (has_cms_perm(request.user, "add_article") or has_cms_perm(request.user, "change_article") or has_cms_perm(request.user, "view_all_articles")):
            raise PermissionDenied("شما مجوز مشاهده مقالات مدیریتی را ندارید.")
        articles = Article.objects.all() if has_cms_perm(request.user, "view_all_articles") else Article.objects.filter(author=request.user)
        articles = articles.select_related("author").prefetch_related("category", "tags")
        return Response(ArticleManagementSerializer(articles, many=True, context={"request": request}).data)

    def post(self, request):
        require_perm(request.user, "article_module.add_article")
        if "slug" in request.data and not has_cms_perm(request.user, "manage_article_roles"):
            raise PermissionDenied("فقط مدیر محتوا می‌تواند نشانی مقاله را تعیین کند.")
        serializer = ArticleManagementSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        article = serializer.save(author=request.user, status=Article.Status.DRAFT)
        return Response(ArticleManagementSerializer(article, context={"request": request}).data, status=status.HTTP_201_CREATED)


class ArticleManagementDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        require_perm(request.user, "article_module.change_article")
        article = managed_article_or_404(request.user, pk)
        return Response(ArticleManagementSerializer(article, context={"request": request}).data)

    def patch(self, request, pk):
        require_perm(request.user, "article_module.change_article")
        article = managed_article_or_404(request.user, pk)
        if "slug" in request.data and not has_cms_perm(request.user, "manage_article_roles"):
            raise PermissionDenied("فقط مدیر محتوا می‌تواند نشانی مقاله را ویرایش کند.")
        serializer = ArticleManagementSerializer(article, data=request.data, partial=True, context={"request": request})
        serializer.is_valid(raise_exception=True)
        article = serializer.save()
        return Response(ArticleManagementSerializer(article, context={"request": request}).data)


class ArticleWorkflowView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        action = request.data.get("action")
        article = managed_article_or_404(request.user, pk)

        if action == "save_draft":
            require_perm(request.user, "article_module.change_article")
            article.status = Article.Status.DRAFT
            article.scheduled_at = None
            article.published_at = None
        elif action == "submit_review":
            require_perm(request.user, "article_module.change_article")
            article.status = Article.Status.REVIEW
            article.scheduled_at = None
            article.published_at = None
        elif action == "approve":
            require_perm(request.user, "article_module.review_article")
            if article.status != Article.Status.REVIEW:
                raise ValidationError("فقط مقاله‌های در انتظار بررسی قابل تأیید هستند.")
            article.status = Article.Status.APPROVED
            article.scheduled_at = None
            article.published_at = None
        elif action == "reject":
            require_perm(request.user, "article_module.review_article")
            if article.status != Article.Status.REVIEW:
                raise ValidationError("فقط مقاله‌های در انتظار بررسی قابل رد هستند.")
            article.status = Article.Status.DRAFT
            article.scheduled_at = None
            article.published_at = None
        else:
            raise ValidationError({"action": "عملیات گردش کار نامعتبر است."})

        article.save()
        return Response(ArticleManagementSerializer(article, context={"request": request}).data)


class ArticlePublicationView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        require_perm(request.user, "article_module.publish_article")
        # هر دارنده مجوز انتشار می‌تواند هر مقاله‌ای را مستقیماً منتشر کند.
        article = get_object_or_404(Article, pk=pk)

        scheduled_at = request.data.get("scheduled_at")
        if scheduled_at:
            from rest_framework.fields import DateTimeField
            scheduled_at = DateTimeField().run_validation(scheduled_at)
            if scheduled_at <= timezone.now():
                raise ValidationError({"scheduled_at": "زمان انتشار باید در آینده باشد."})
            # وضعیت approved فقط برای سازگاری job زمان‌بندی قدیمی استفاده می‌شود؛
            # این وضعیت یک مرحله تأیید یا محدودیت دسترسی نیست.
            article.status = Article.Status.APPROVED
            article.published_at = None
            article.scheduled_at = scheduled_at
            article.save()
            return Response(ArticleManagementSerializer(article, context={"request": request}).data)

        article.publish()
        return Response(ArticleManagementSerializer(article, context={"request": request}).data)



class ArticleManagementDeleteView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, pk):
        article = managed_article_or_404(request.user, pk)
        if article.status != Article.Status.DRAFT and not has_cms_perm(request.user, "delete_article"):
            raise PermissionDenied("فقط پیش‌نویس‌های خودتان را می‌توانید حذف کنید.")
        if article.author_id != request.user.id:
            require_perm(request.user, "article_module.delete_article")
        article.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ArticleUnpublishView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        require_perm(request.user, "article_module.publish_article")
        article = get_object_or_404(Article, pk=pk, status=Article.Status.PUBLISHED)
        article.status = Article.Status.ARCHIVED
        article.scheduled_at = None
        article.save()
        return Response(ArticleManagementSerializer(article, context={"request": request}).data)


class ArticleImageUploadView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request, pk):
        require_perm(request.user, "article_module.change_article")
        article = managed_article_or_404(request.user, pk)
        serializer = ArticleImageUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        image = ArticleImage.objects.create(
            article=article, image=serializer.validated_data["image"],
            alt_text=serializer.validated_data.get("alt_text", ""), uploaded_by=request.user,
        )
        if serializer.validated_data.get("is_cover"):
            article.image.name = image.image.name
            article.image_alt = image.alt_text
            article.save(update_fields=["image", "image_alt", "updated_at"])
        return Response(ArticleImageSerializer(image, context={"request": request}).data, status=status.HTTP_201_CREATED)


class ArticleCategoryManagementView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        require_perm(request.user, "article_module.view_all_articles")
        return Response(ArticleCategorySerializer(ArticleCategory.objects.all(), many=True).data)

    def post(self, request):
        require_perm(request.user, "article_module.view_all_articles")
        serializer = ArticleCategorySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(ArticleCategorySerializer(serializer.save()).data, status=status.HTTP_201_CREATED)


class ArticleCategoryDetailManagementView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, pk):
        require_perm(request.user, "article_module.view_all_articles")
        category = get_object_or_404(ArticleCategory, pk=pk)
        serializer = ArticleCategorySerializer(category, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        return Response(ArticleCategorySerializer(serializer.save()).data)

    def delete(self, request, pk):
        require_perm(request.user, "article_module.delete_article")
        category = get_object_or_404(ArticleCategory, pk=pk)
        if category.children.exists():
            raise ValidationError("ابتدا زیر‌دسته‌ها را به دسته‌بندی دیگری منتقل یا حذف کنید.")
        # حذف دسته‌بندی، فقط ارتباط آن را از مقاله‌ها جدا می‌کند و خود مقاله‌ها باقی می‌مانند.
        category.articles.clear()
        category.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ArticleTagManagementView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        require_perm(request.user, "article_module.view_all_articles")
        return Response(ArticleTagSerializer(ArticleTag.objects.all(), many=True).data)

    def post(self, request):
        require_perm(request.user, "article_module.view_all_articles")
        serializer = ArticleTagSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(ArticleTagSerializer(serializer.save()).data, status=status.HTTP_201_CREATED)


class ArticleTagDetailManagementView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, pk):
        require_perm(request.user, "article_module.view_all_articles")
        tag = get_object_or_404(ArticleTag, pk=pk)
        serializer = ArticleTagSerializer(tag, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        return Response(ArticleTagSerializer(serializer.save()).data)

    def delete(self, request, pk):
        require_perm(request.user, "article_module.delete_article")
        tag = get_object_or_404(ArticleTag, pk=pk)
        # حذف برچسب، فقط ارتباط آن را از مقاله‌ها جدا می‌کند و خود مقاله‌ها باقی می‌مانند.
        tag.articles.clear()
        tag.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class PublicArticleCommentListCreateView(APIView):
    permission_classes = [AllowAny]

    def get(self, request, slug):
        article = get_object_or_404(public_articles(), slug=slug)
        comment_rows = list(article.comments.values_list("id", "parent_id", "status", "is_deleted"))
        parent_map = {comment_id: parent_id for comment_id, parent_id, _status, _deleted in comment_rows}
        status_map = {comment_id: comment_status for comment_id, _parent, comment_status, _deleted in comment_rows}
        deleted_map = {comment_id: is_deleted for comment_id, _parent, _status, is_deleted in comment_rows}
        # فقط والدهای لازم برای نمایش یک پاسخ تأییدشده به‌صورت placeholder می‌آیند؛
        # حذف‌شده‌هایی که پاسخ تأییدشده ندارند در خروجی عمومی نمایش داده نمی‌شوند.
        placeholder_ids = set()

        # هر والدِ تأییدنشده‌ای که در مسیر یک پاسخ تأییدشده قرار دارد،
        # باید به‌صورت tombstone نمایش داده شود تا پاسخ عمومی یتیم نماند.
        for comment_id, _parent, comment_status, _deleted in comment_rows:
            if comment_status != ArticleComment.Status.APPROVED or _deleted:
                continue
            current_parent_id = parent_map.get(comment_id)
            visited = set()
            while current_parent_id and current_parent_id not in visited:
                visited.add(current_parent_id)
                if status_map.get(current_parent_id) != ArticleComment.Status.APPROVED or deleted_map.get(current_parent_id, False):
                    placeholder_ids.add(current_parent_id)
                current_parent_id = parent_map.get(current_parent_id)

        comments = article.comments.filter(
            parent__isnull=True
        ).filter(
            Q(status=ArticleComment.Status.APPROVED, is_deleted=False)
            | Q(id__in=placeholder_ids)
        ).select_related("user").prefetch_related("children__user")
        context = {"request": request, "public_placeholder_ids": placeholder_ids}
        return Response(ArticleCommentSerializer(comments, many=True, context=context).data)

    def post(self, request, slug):
        if not request.user.is_authenticated:
            raise PermissionDenied("برای ثبت دیدگاه ابتدا وارد حساب کاربری شوید.")
        article = get_object_or_404(public_articles(), slug=slug)
        serializer = ArticleCommentCreateSerializer(data=request.data, context={"article": article})
        serializer.is_valid(raise_exception=True)
        comment = serializer.save(article=article, user=request.user, status=ArticleComment.Status.PENDING)
        return Response({"id": comment.id, "status": comment.status, "detail": "دیدگاه پس از بررسی نمایش داده می‌شود."}, status=status.HTTP_201_CREATED)


class ArticleCommentModerationPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100


class ArticleCommentModerationListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        require_perm(request.user, "article_module.moderate_article_comments")

        comments = ArticleComment.objects.select_related("article", "user")
        article_id = request.query_params.get("article")
        if article_id:
            if not article_id.isdigit():
                raise ValidationError({"article": "شناسه مقاله معتبر نیست."})
            comments = comments.filter(article_id=int(article_id))

        stats = comments.filter(is_deleted=False).values("status").annotate(total=Count("id"))
        counts = {"pending": 0, "approved": 0, "rejected": 0, "deleted": comments.filter(is_deleted=True).count(), "total": 0}
        for item in stats:
            counts[item["status"]] = item["total"]
            counts["total"] += item["total"]

        matching = comments
        selected_status = request.query_params.get("status")
        if selected_status == "deleted":
            matching = matching.filter(is_deleted=True)
        elif selected_status in ArticleComment.Status.values:
            matching = matching.filter(status=selected_status, is_deleted=False)

        search = request.query_params.get("search", "").strip()
        if search:
            matching = matching.filter(
                Q(text__icontains=search)
                | Q(user__username__icontains=search)
                | Q(user__first_name__icontains=search)
                | Q(user__last_name__icontains=search)
                | Q(article__title__icontains=search)
            )

        matched_ids = set(matching.values_list("id", flat=True))
        parent_map = dict(ArticleComment.objects.values_list("id", "parent_id"))
        root_ids = set()
        for comment_id in matched_ids:
            current_id = comment_id
            visited = set()
            while current_id and current_id not in visited:
                visited.add(current_id)
                parent_id = parent_map.get(current_id)
                if parent_id is None:
                    root_ids.add(current_id)
                    break
                current_id = parent_id

        reply_queryset = ArticleComment.objects.select_related("user", "article")
        if selected_status in ArticleComment.Status.values:
            reply_queryset = reply_queryset.filter(is_deleted=False)
        roots = ArticleComment.objects.filter(
            parent__isnull=True, id__in=root_ids
        )
        if selected_status in ArticleComment.Status.values:
            roots = roots.filter(is_deleted=False)
        roots = roots.select_related("article", "user").prefetch_related(
            Prefetch(
                "children",
                queryset=reply_queryset.order_by("create_date", "id"),
            )
        ).order_by("-create_date", "-id")

        paginator = ArticleCommentModerationPagination()
        page = paginator.paginate_queryset(roots, request, view=self)
        response = paginator.get_paginated_response(
            ArticleCommentAdminSerializer(page, many=True, context={"request": request}).data
        )
        response.data["stats"] = counts
        return response


class ArticleCommentModerationDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, pk):
        require_perm(request.user, "article_module.moderate_article_comments")
        comment = get_object_or_404(ArticleComment, pk=pk)
        serializer = ArticleCommentModerationSerializer(comment, data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(ArticleCommentSerializer(serializer.save(), context={"request": request}).data)

    def delete(self, request, pk):
        require_perm(request.user, "article_module.moderate_article_comments")
        comment = get_object_or_404(ArticleComment, pk=pk)
        # همه دیدگاه‌های حذف‌شده را برای سابقه و مدیریت نگه می‌داریم.
        # API عمومی فقط در صورت نیاز به حفظ زنجیره پاسخ‌های تأییدشده placeholder می‌سازد.
        if not comment.is_deleted:
            comment.is_deleted = True
            comment.save(update_fields=["is_deleted"])

        return Response(status=status.HTTP_204_NO_CONTENT)


class ArticleCommentReportCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        comment = get_object_or_404(ArticleComment, pk=pk, status=ArticleComment.Status.APPROVED, is_deleted=False)
        if comment.user_id == request.user.id:
            raise ValidationError("نمی‌توانید دیدگاه خودتان را گزارش کنید.")
        if ArticleCommentReport.objects.filter(comment=comment, reporter=request.user).exists():
            raise ValidationError("این دیدگاه را قبلاً گزارش کرده‌اید.")
        serializer = ArticleCommentReportCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                report = serializer.save(comment=comment, reporter=request.user)
        except IntegrityError:
            raise ValidationError("این دیدگاه را قبلاً گزارش کرده‌اید.")
        return Response({"id": report.id, "detail": "گزارش شما ثبت شد و برای بررسی ارسال شد."}, status=status.HTTP_201_CREATED)


class ArticleCommentReportListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        require_perm(request.user, "article_module.moderate_article_comments")
        reports = ArticleCommentReport.objects.select_related("comment__article", "comment__user", "reporter").order_by("-created_at", "-id")
        selected_status = request.query_params.get("status", "pending")
        if selected_status in ArticleCommentReport.Status.values:
            reports = reports.filter(status=selected_status)
        elif selected_status != "all":
            raise ValidationError({"status": "وضعیت گزارش معتبر نیست."})
        search = request.query_params.get("search", "").strip()
        if search:
            reports = reports.filter(Q(reason__icontains=search) | Q(comment__text__icontains=search) | Q(reporter__username__icontains=search) | Q(comment__article__title__icontains=search))
        paginator = ArticleCommentModerationPagination()
        page = paginator.paginate_queryset(reports, request, view=self)
        return paginator.get_paginated_response(ArticleCommentReportAdminSerializer(page, many=True).data)


class ArticleCommentReportDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, pk):
        require_perm(request.user, "article_module.moderate_article_comments")
        report = get_object_or_404(ArticleCommentReport, pk=pk)
        selected_status = request.data.get("status")
        if selected_status not in (ArticleCommentReport.Status.REVIEWED, ArticleCommentReport.Status.DISMISSED, ArticleCommentReport.Status.PENDING):
            raise ValidationError({"status": "وضعیت گزارش معتبر نیست."})
        report.status = selected_status
        report.reviewed_by = request.user if selected_status != ArticleCommentReport.Status.PENDING else None
        report.reviewed_at = timezone.now() if selected_status != ArticleCommentReport.Status.PENDING else None
        report.save(update_fields=["status", "reviewed_by", "reviewed_at"])
        return Response(ArticleCommentReportAdminSerializer(report).data)
