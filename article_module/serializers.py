import re
from urllib.parse import urlparse

from django.conf import settings
from rest_framework import serializers
from django.db.models import Q

from account_module.serializers import PublicUserSerializer
from .models import Article, ArticleCategory, ArticleComment, ArticleCommentReport, ArticleImage, ArticleTag


ALLOWED_NODES = {"doc", "paragraph", "heading", "text", "bulletList", "orderedList", "listItem", "blockquote", "codeBlock", "horizontalRule", "image", "table", "tableRow", "tableHeader", "tableCell", "hardBreak"}
ALLOWED_MARKS = {"bold", "italic", "underline", "strike", "code", "link", "textStyle"}
FONT_FAMILIES = {"Vazirmatn", "IRANSans", "Arial", "Tahoma", "system"}
FONT_SIZES = {"12px", "14px", "15px", "16px", "18px", "20px", "24px", "28px", "32px"}
ALLOWED_COLORS = {"#111827", "#374151", "#6B7280", "#DC2626", "#2563EB", "#059669", "#EAB308", "#EC4899", "#9333EA", "#F97316", "#FFFFFF"}


def validate_rich_document(document, *, allowed_image_urls=None):
    if not isinstance(document, dict) or document.get("type") != "doc":
        raise serializers.ValidationError("ساختار محتوا باید یک سند Tiptap با ریشه doc باشد.")
    node_count = 0

    def walk(node, depth=0):
        nonlocal node_count
        node_count += 1
        if depth > 20 or node_count > 3000:
            raise serializers.ValidationError("ساختار محتوا بیش از حد عمیق یا بزرگ است.")
        if not isinstance(node, dict) or node.get("type") not in ALLOWED_NODES:
            raise serializers.ValidationError("نوع یکی از بلوک‌های محتوا مجاز نیست.")
        attrs = node.get("attrs") or {}
        if not isinstance(attrs, dict):
            raise serializers.ValidationError("ویژگی‌های بلوک نامعتبر است.")
        allowed_node_attrs = {
            "heading": {"level", "textAlign"}, "paragraph": {"textAlign"}, "orderedList": {"start", "type"},
            "image": {"src", "alt", "title", "width", "height"},
            "tableCell": {"colspan", "rowspan", "colwidth"},
            "tableHeader": {"colspan", "rowspan", "colwidth"},
        }
        if set(attrs) - allowed_node_attrs.get(node["type"], set()):
            raise serializers.ValidationError("یکی از ویژگی‌های بلوک مجاز نیست.")
        if node["type"] == "text" and (not isinstance(node.get("text"), str) or len(node["text"]) > 100000):
            raise serializers.ValidationError("متن یکی از بلوک‌ها نامعتبر یا بیش از حد طولانی است.")
        if attrs.get("textAlign") not in (None, "left", "center", "right"):
            raise serializers.ValidationError("جهت چینش متن معتبر نیست.")
        if node["type"] == "heading" and attrs.get("level", 2) not in (2, 3, 4):
            raise serializers.ValidationError("سطح تیتر باید ۲، ۳ یا ۴ باشد.")
        if node["type"] == "orderedList":
            if attrs.get("start", 1) is not None and (not isinstance(attrs.get("start", 1), int) or attrs.get("start", 1) < 1):
                raise serializers.ValidationError("شماره آغاز فهرست معتبر نیست.")
            if attrs.get("type") not in (None, "1", "a", "A", "i", "I"):
                raise serializers.ValidationError("نوع شماره‌گذاری فهرست مجاز نیست.")
        if node["type"] == "image":
            src = attrs.get("src", "")
            parsed = urlparse(src)
            if parsed.scheme or parsed.netloc or not src.startswith(settings.MEDIA_URL) or (allowed_image_urls is not None and src not in allowed_image_urls):
                raise serializers.ValidationError("تصویر محتوا باید از مسیر رسانه‌ای همین سایت آپلود شده باشد.")
        marks = node.get("marks", [])
        if not isinstance(marks, list):
            raise serializers.ValidationError("قالب‌بندی متن نامعتبر است.")
        for mark in marks:
            if not isinstance(mark, dict) or mark.get("type") not in ALLOWED_MARKS:
                raise serializers.ValidationError("نوع قالب‌بندی متن مجاز نیست.")
            mark_attrs = mark.get("attrs") or {}
            allowed_mark_attrs = {
                "link": {"href", "target", "rel", "class", "title"},
                "textStyle": {"fontFamily", "fontSize", "color", "backgroundColor"},
            }
            if not isinstance(mark_attrs, dict) or set(mark_attrs) - allowed_mark_attrs.get(mark["type"], set()):
                raise serializers.ValidationError("ویژگی قالب‌بندی متن مجاز نیست.")
            if mark["type"] == "textStyle":
                background_color = mark_attrs.get("backgroundColor")
                if background_color is not None and background_color not in {"#FEF08A", "#BBF7D0", "#BFDBFE", "#FBCFE8", "#FED7AA", "#E9D5FF", "#E5E7EB"}:
                    raise serializers.ValidationError("رنگ پس‌زمینه متن مجاز نیست.")
            if mark["type"] == "link":
                href = mark_attrs.get("href", "")
                parsed = urlparse(href)
                if (
                    not isinstance(href, str)
                    or not href.strip()
                    or href.startswith("//")
                    or (parsed.scheme and not href.lower().startswith(("http://", "https://", "mailto:")) and not re.match(r"^[^/:?#]+:\d+(?:/|$)", href))
                ):
                    raise serializers.ValidationError("نشانی لینک معتبر نیست.")
                if mark_attrs.get("target") not in (None, "_blank", "_self"):
                    raise serializers.ValidationError("مقصد لینک مجاز نیست.")
                link_title = mark_attrs.get("title")
                if link_title is not None and (not isinstance(link_title, str) or len(link_title) > 255):
                    raise serializers.ValidationError("عنوان لینک معتبر نیست.")
                link_class = mark_attrs.get("class")
                if link_class is not None and (
                    not isinstance(link_class, str)
                    or len(link_class) > 100
                    or any(not (char.isalnum() or char in " _-") for char in link_class)
                ):
                    raise serializers.ValidationError("کلاس ظاهری لینک معتبر نیست.")
            if mark["type"] == "textStyle":
                if mark_attrs.get("fontFamily") and mark_attrs["fontFamily"] not in FONT_FAMILIES:
                    raise serializers.ValidationError("فونت انتخاب‌شده مجاز نیست.")
                if mark_attrs.get("fontSize") and mark_attrs["fontSize"] not in FONT_SIZES:
                    raise serializers.ValidationError("اندازه فونت مجاز نیست.")
                if mark_attrs.get("color") and mark_attrs["color"] not in ALLOWED_COLORS:
                    raise serializers.ValidationError("رنگ انتخاب‌شده مجاز نیست.")
        children = node.get("content", [])
        if not isinstance(children, list):
            raise serializers.ValidationError("ساختار فرزندان بلوک نامعتبر است.")
        for child in children:
            walk(child, depth + 1)

    walk(document)
    return document


class ArticleCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = ArticleCategory
        fields = ("id", "title", "slug", "about", "image", "parent", "is_active")

    def validate_title(self, value):
        normalized = value.strip().casefold()
        matches = ArticleCategory.objects.filter(title__iexact=normalized)
        if self.instance:
            matches = matches.exclude(pk=self.instance.pk)
        if matches.exists():
            raise serializers.ValidationError("دسته‌بندی با این نام از قبل وجود دارد.")
        return value.strip()


class ArticleTagSerializer(serializers.ModelSerializer):
    class Meta:
        model = ArticleTag
        fields = ("id", "title", "slug", "is_active")

    def validate_title(self, value):
        normalized = value.strip().casefold()
        matches = ArticleTag.objects.filter(title__iexact=normalized)
        if self.instance:
            matches = matches.exclude(pk=self.instance.pk)
        if matches.exists():
            raise serializers.ValidationError("برچسب با این نام از قبل وجود دارد.")
        return value.strip()


class ArticleImageSerializer(serializers.ModelSerializer):
    url = serializers.SerializerMethodField()

    class Meta:
        model = ArticleImage
        fields = ("id", "url", "alt_text", "created_at")
        read_only_fields = fields

    def get_url(self, obj):
        return obj.image.url



class ArticleImageUploadSerializer(serializers.Serializer):
    image = serializers.ImageField()
    alt_text = serializers.CharField(required=False, allow_blank=True, max_length=255)
    is_cover = serializers.BooleanField(required=False, default=False)

    def validate_image(self, value):
        if value.size > 5 * 1024 * 1024:
            raise serializers.ValidationError("حداکثر حجم تصویر ۵ مگابایت است.")
        return value


class ArticleCommentSerializer(serializers.ModelSerializer):
    user = serializers.SerializerMethodField()
    text = serializers.SerializerMethodField()
    parent_user = serializers.SerializerMethodField()
    parent_is_reply = serializers.BooleanField(source="parent.parent_id", read_only=True)
    replies = serializers.SerializerMethodField()
    is_deleted = serializers.BooleanField(read_only=True)

    class Meta:
        model = ArticleComment
        fields = ("id", "article", "user", "text", "parent", "parent_user", "parent_is_reply", "is_deleted", "status", "create_date", "replies")
        read_only_fields = fields

    @staticmethod
    def _deleted_user():
        return {"id": 0, "username": "deleted", "first_name": "کاربر", "last_name": "حذف‌شده", "avatar": None, "about_user": None}

    def _is_public_placeholder(self, obj):
        placeholder_ids = self.context.get("public_placeholder_ids", set())
        return obj.is_deleted or (
            obj.status != ArticleComment.Status.APPROVED and obj.id in placeholder_ids
        )

    def get_user(self, obj):
        return self._deleted_user() if self._is_public_placeholder(obj) else PublicUserSerializer(obj.user).data

    def get_text(self, obj):
        return "این دیدگاه حذف شده است" if self._is_public_placeholder(obj) else obj.text

    def get_parent_user(self, obj):
        if not obj.parent_id:
            return None
        if self._is_public_placeholder(obj.parent):
            return self._deleted_user()
        return PublicUserSerializer(obj.parent.user).data

    def get_replies(self, obj):
        placeholder_ids = self.context.get("public_placeholder_ids", set())
        replies = obj.children.filter(
            Q(status=ArticleComment.Status.APPROVED, is_deleted=False)
            | Q(id__in=placeholder_ids)
        ).select_related("user", "parent__user").order_by("create_date", "id")
        return ArticleCommentSerializer(replies, many=True, context=self.context).data


class ArticleSerializer(serializers.ModelSerializer):
    category = ArticleCategorySerializer(many=True, read_only=True)
    tags = ArticleTagSerializer(many=True, read_only=True)
    author = PublicUserSerializer(read_only=True)

    class Meta:
        model = Article
        fields = ("id", "title", "slug", "short_description", "content", "content_json", "image", "image_alt", "author", "category", "tags", "published_at", "created_at", "updated_at", "pub_date", "is_published", "meta_title", "meta_description")
        read_only_fields = fields


class ArticleManagementSerializer(serializers.ModelSerializer):
    category = serializers.PrimaryKeyRelatedField(queryset=ArticleCategory.objects.filter(is_active=True), many=True, required=False)
    tags = serializers.PrimaryKeyRelatedField(queryset=ArticleTag.objects.filter(is_active=True), many=True, required=False)
    author = PublicUserSerializer(read_only=True)

    class Meta:
        model = Article
        fields = ("id", "title", "slug", "short_description", "content", "content_json", "image", "image_alt", "author", "category", "tags", "status", "scheduled_at", "published_at", "created_at", "updated_at", "meta_title", "meta_description")
        read_only_fields = ("id", "author", "status", "scheduled_at", "published_at", "created_at", "updated_at")

    def validate_content_json(self, value):
        allowed = set()
        if self.instance is not None:
            allowed = {item.image.url for item in self.instance.content_images.all()}
        return validate_rich_document(value, allowed_image_urls=allowed)


class ArticleCommentCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = ArticleComment
        fields = ("text", "parent")

    def validate_text(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("متن دیدگاه نمی‌تواند خالی باشد.")
        return value

    def validate(self, attrs):
        parent = attrs.get("parent")
        article = self.context["article"]
        if parent and (parent.article_id != article.id or parent.status != ArticleComment.Status.APPROVED):
            raise serializers.ValidationError({"parent": "پاسخ فقط به دیدگاه تأییدشده همان مقاله مجاز است."})
        return attrs


class ArticleCommentModerationSerializer(serializers.ModelSerializer):
    is_deleted = serializers.BooleanField(required=False)

    class Meta:
        model = ArticleComment
        fields = ("status", "is_deleted")

    def validate_status(self, value):
        if value not in (ArticleComment.Status.PENDING, ArticleComment.Status.APPROVED, ArticleComment.Status.REJECTED):
            raise serializers.ValidationError("وضعیت باید pending، approved یا rejected باشد.")
        return value


class ArticleCommentAdminSerializer(serializers.ModelSerializer):
    user = serializers.SerializerMethodField()
    text = serializers.SerializerMethodField()
    article_title = serializers.CharField(source="article.title", read_only=True)
    article_slug = serializers.CharField(source="article.slug", read_only=True)
    replies = serializers.SerializerMethodField()
    parent_user = serializers.SerializerMethodField()
    is_deleted = serializers.BooleanField(read_only=True)

    class Meta:
        model = ArticleComment
        fields = ("id", "article", "article_title", "article_slug", "user", "text", "parent", "parent_user", "is_deleted", "status", "create_date", "replies")
        read_only_fields = fields

    def get_parent_user(self, obj):
        if not obj.parent_id:
            return None
        parent_user = obj.parent.user
        display_name = " ".join(
            part for part in (parent_user.first_name, parent_user.last_name) if part
        ) or parent_user.username
        return {
            "id": parent_user.id,
            "username": parent_user.username,
            "first_name": parent_user.first_name,
            "last_name": parent_user.last_name,
            "display_name": display_name,
        }

    @staticmethod
    def _deleted_user():
        return {"id": 0, "username": "deleted", "first_name": "کاربر", "last_name": "حذف‌شده"}

    def get_user(self, obj):
        return PublicUserSerializer(obj.user).data

    def get_text(self, obj):
        # Keep the original text available to moderators, even after soft deletion.
        return obj.text

    def get_replies(self, obj):
        replies = obj.children.select_related("user", "article", "parent__user").order_by("create_date", "id")
        return ArticleCommentAdminSerializer(replies, many=True, context=self.context).data


class ArticleCommentReportCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = ArticleCommentReport
        fields = ("reason",)

    def validate_reason(self, value):
        return value.strip()


class ArticleCommentReportAdminSerializer(serializers.ModelSerializer):
    reporter = serializers.SerializerMethodField()
    comment_text = serializers.CharField(source="comment.text", read_only=True)
    article_title = serializers.CharField(source="comment.article.title", read_only=True)
    article_slug = serializers.CharField(source="comment.article.slug", read_only=True)
    comment_status = serializers.CharField(source="comment.status", read_only=True)
    comment_is_deleted = serializers.BooleanField(source="comment.is_deleted", read_only=True)
    comment_user = serializers.CharField(source="comment.user.username", read_only=True)

    class Meta:
        model = ArticleCommentReport
        fields = ("id", "comment", "comment_text", "comment_status", "comment_is_deleted", "comment_user", "article_title", "article_slug", "reporter", "reason", "status", "created_at", "reviewed_at")
        read_only_fields = fields

    def get_reporter(self, obj):
        return {"id": obj.reporter_id, "username": obj.reporter.get_username(), "first_name": obj.reporter.first_name, "last_name": obj.reporter.last_name}
