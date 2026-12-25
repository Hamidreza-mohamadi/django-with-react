from django.utils import timezone
from html import escape
from html.parser import HTMLParser
import re
from rest_framework import serializers

from .models import Attribute, AttributeValue, Category, Product, ProductComment, ProductCommentReport, ProductGallery, ProductVariant



class ProductDescriptionSanitizer(HTMLParser):
    allowed_tags = {"p", "br", "h2", "h3", "h4", "strong", "b", "em", "i", "u", "s", "ul", "ol", "li", "blockquote", "table", "thead", "tbody", "tr", "th", "td", "a", "img", "span", "hr"}
    void_tags = {"br", "img", "hr"}
    blocked_tags = {"script", "style", "iframe", "object", "embed", "svg", "math", "form"}
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.output = []
        self.stack = []
        self.blocked_depth = 0

    @staticmethod
    def safe_url(value, image=False):
        value = (value or "").strip()
        if value.startswith(("https://", "http://", "/")) and not value.startswith("//"):
            return value
        if not image and value.startswith(("mailto:", "tel:")):
            return value
        return ""

    @staticmethod
    def safe_style(value):
        declarations = []
        for item in (value or "").split(";"):
            if ":" not in item:
                continue
            key, raw = item.split(":", 1)
            key, raw = key.strip().lower(), raw.strip()
            if key == "font-size" and re.fullmatch(r"(?:[0-9]{1,2})(?:px|pt|em|rem)", raw):
                declarations.append(f"{key}: {raw}")
            elif key in {"color", "background-color"} and re.fullmatch(r"#[0-9a-fA-F]{3,8}|(?:rgb|rgba)\([0-9.,% ]+\)", raw):
                declarations.append(f"{key}: {raw}")
            elif key == "text-align" and raw in {"left", "center", "right"}:
                declarations.append(f"{key}: {raw}")
        return "; ".join(declarations)

    def handle_starttag(self, tag, attrs):
        if tag in self.blocked_tags:
            self.blocked_depth += 1
            return
        if self.blocked_depth or tag not in self.allowed_tags:
            return
        attributes = dict(attrs)
        safe = []
        if tag == "a":
            href = self.safe_url(attributes.get("href"))
            if href:
                safe.extend([("href", href), ("rel", "noopener noreferrer")])
                if attributes.get("target") == "_blank":
                    safe.append(("target", "_blank"))
        elif tag == "img":
            src = self.safe_url(attributes.get("src"), image=True)
            if src:
                safe.extend([("src", src), ("alt", attributes.get("alt", "")[:300])])
        if tag in {"a", "img"} and attributes.get("title"):
            safe.append(("title", attributes["title"][:300]))
        style = self.safe_style(attributes.get("style"))
        if style and tag in {"span", "p", "h2", "h3", "h4", "th", "td"}:
            safe.append(("style", style))
        rendered = "".join(f' {key}="{escape(str(value), quote=True)}"' for key, value in safe)
        self.output.append(f"<{tag}{rendered}>")
        if tag not in self.void_tags:
            self.stack.append(tag)

    def handle_endtag(self, tag):
        if tag in self.blocked_tags and self.blocked_depth:
            self.blocked_depth -= 1
            return
        if self.blocked_depth or tag not in self.allowed_tags or tag in self.void_tags or tag not in self.stack:
            return
        while self.stack:
            current = self.stack.pop()
            self.output.append(f"</{current}>")
            if current == tag:
                break

    def handle_data(self, data):
        if not self.blocked_depth:
            self.output.append(escape(data))

    def handle_entityref(self, name):
        if not self.blocked_depth:
            self.output.append(f"&{name};")

    def handle_charref(self, name):
        if not self.blocked_depth:
            self.output.append(f"&#{name};")

    def handle_comment(self, data):
        return

    def finish(self):
        while self.stack:
            self.output.append(f"</{self.stack.pop()}>")
        return "".join(self.output)


def sanitize_product_description(value):
    parser = ProductDescriptionSanitizer()
    parser.feed(value or "")
    parser.close()
    return parser.finish()


class CategorySerializer(serializers.ModelSerializer):
    name = serializers.CharField(source="title", read_only=True)
    description = serializers.CharField(source="about", read_only=True)

    class Meta:
        model = Category
        fields = ["id", "title", "name", "slug", "is_active", "image", "description"]


class ProductAttributeSerializer(serializers.ModelSerializer):
    attribute_id = serializers.IntegerField(source="attribute.id", read_only=True)
    title = serializers.CharField(source="attribute.title", read_only=True)

    class Meta:
        model = AttributeValue
        fields = ["id", "attribute_id", "title", "value"]


class ProductVariantSerializer(serializers.ModelSerializer):
    title = serializers.SerializerMethodField()
    attribute_values = ProductAttributeSerializer(source="attributes", many=True, read_only=True)
    stock = serializers.IntegerField(source="inventory", read_only=True)
    regular_price = serializers.IntegerField(source="price", read_only=True)
    price = serializers.SerializerMethodField()

    class Meta:
        model = ProductVariant
        fields = ["id", "title", "sku", "price", "regular_price", "stock", "is_active", "attribute_values"]

    def get_title(self, obj):
        return obj.display_title

    def get_price(self, obj):
        return obj.effective_price


class ProductSerializer(serializers.ModelSerializer):
    description = serializers.SerializerMethodField()
    category = CategorySerializer(many=True, read_only=True)
    name = serializers.CharField(source="title", read_only=True)
    stock = serializers.SerializerMethodField()
    price = serializers.SerializerMethodField()
    compare_price = serializers.SerializerMethodField()
    is_available = serializers.SerializerMethodField()
    views = serializers.IntegerField(read_only=True)
    sales_count = serializers.IntegerField(read_only=True)
    variants = ProductVariantSerializer(many=True, read_only=True)
    product_attributes = serializers.SerializerMethodField()
    gallery_images = serializers.SerializerMethodField()
    images = serializers.SerializerMethodField()

    class ProductSerializer(serializers.ModelSerializer):
    description = serializers.SerializerMethodField()
    category = CategorySerializer(many=True, read_only=True)
    name = serializers.CharField(source="title", read_only=True)
    stock = serializers.SerializerMethodField()
    price = serializers.SerializerMethodField()
    compare_price = serializers.SerializerMethodField()
    is_available = serializers.SerializerMethodField()
    views = serializers.IntegerField(read_only=True)
    sales_count = serializers.IntegerField(read_only=True)
    rating = serializers.FloatField(read_only=True)
    variants = ProductVariantSerializer(many=True, read_only=True)
    product_attributes = serializers.SerializerMethodField()
    gallery_images = serializers.SerializerMethodField()
    images = serializers.SerializerMethodField()

    class Meta:
        model = Product
        exclude = ("favorited_by",)

    def get_description(self, obj):
        return sanitize_product_description(obj.description)

    def get_product_attributes(self, obj):
        return [{"id": attribute.id, "title": attribute.title} for attribute in obj.attributes.all()]

    def get_gallery_images(self, obj):
        request = self.context.get("request")
        return [
            {"id": image.id, "url": request.build_absolute_uri(image.image.url) if request else image.image.url}
            for image in obj.productgallery_set.all()
        ]

    def get_images(self, obj):
        request = self.context.get("request")
        urls = []
        if obj.image:
            urls.append(request.build_absolute_uri(obj.image.url) if request else obj.image.url)
        for image in obj.productgallery_set.all():
            urls.append(request.build_absolute_uri(image.image.url) if request else image.image.url)
        return urls

    def get_stock(self, obj):
        return sum(
            variant.inventory
            for variant in obj.variants.all()
            if variant.is_active
        )

    def get_price(self, obj):
        variant = obj.variants.filter(is_active=True).order_by("price", "id").first()
        base_price = variant.price if variant else 0
        return variant.effective_price if variant else base_price

    def get_compare_price(self, obj):
        regular_variant = obj.variants.filter(is_active=True).order_by("price", "id").first()
        regular_price = regular_variant.price if regular_variant else 0
        current = self.get_price(obj)
        return regular_price if current < regular_price else None

    def get_is_available(self, obj):
        return bool(obj.is_active and self.get_stock(obj) > 0)


class ProductCommentSerializer(serializers.ModelSerializer):
    user = serializers.SerializerMethodField()
    text = serializers.CharField(required=True, allow_blank=False, max_length=500)
    is_deleted = serializers.SerializerMethodField()
    rate = serializers.IntegerField(required=False, allow_null=True, min_value=1, max_value=5)

    class Meta:
        model = ProductComment
        fields = ["id", "product", "user", "text", "create_date", "is_approved", "status", "is_deleted", "parent", "rate"]
        read_only_fields = ["id", "product", "user", "create_date", "is_approved", "status", "is_deleted"]

    def get_is_deleted(self, obj):
        return obj.is_deleted or (obj.status != ProductComment.Status.APPROVED and obj.pk in self.context.get("public_placeholder_ids", set()))

    def get_user(self, obj):
        if obj.is_deleted or (obj.status != ProductComment.Status.APPROVED and obj.pk in self.context.get("public_placeholder_ids", set())):
            return "کاربر حذف‌شده"
        return obj.user.username

    def to_representation(self, instance):
        data = super().to_representation(instance)
        is_placeholder = instance.status != ProductComment.Status.APPROVED and instance.pk in self.context.get("public_placeholder_ids", set())
        if instance.is_deleted or is_placeholder:
            data["text"] = "این دیدگاه حذف شده است"
            data["user"] = "کاربر حذف‌شده"
        return data

    def validate_text(self, value):
        value = (value or "").strip()
        if not value:
            raise serializers.ValidationError("متن نظر نمی‌تواند خالی باشد.")
        if len(value) > 500:
            raise serializers.ValidationError("متن نظر حداکثر می‌تواند ۵۰۰ نویسه باشد.")
        return value

    def validate(self, attrs):
        parent = attrs.get("parent")
        product = self.context["product"]
        if parent and (parent.product_id != product.id or parent.status != ProductComment.Status.APPROVED or parent.is_deleted):
            raise serializers.ValidationError({"parent": "پاسخ فقط به دیدگاه تأییدشده همین محصول مجاز است."})
        return attrs


class ProductCommentModerationSerializer(serializers.ModelSerializer):
    is_deleted = serializers.BooleanField(required=False)

    class Meta:
        model = ProductComment
        fields = ("status", "is_deleted")

    def validate_status(self, value):
        if value not in (ProductComment.Status.PENDING, ProductComment.Status.APPROVED, ProductComment.Status.REJECTED):
            raise serializers.ValidationError("وضعیت دیدگاه معتبر نیست.")
        return value

    def update(self, instance, validated_data):
        if "status" in validated_data:
            instance.status = validated_data["status"]
            instance.is_approved = instance.status == ProductComment.Status.APPROVED
        if "is_deleted" in validated_data:
            instance.is_deleted = validated_data["is_deleted"]
        instance.save()
        return instance


class ProductCommentAdminSerializer(serializers.ModelSerializer):
    user = serializers.SerializerMethodField()
    text = serializers.CharField(read_only=True)
    product_title = serializers.CharField(source="product.title", read_only=True)
    product_slug = serializers.CharField(source="product.slug", read_only=True)
    replies = serializers.SerializerMethodField()
    parent_user = serializers.SerializerMethodField()

    class Meta:
        model = ProductComment
        fields = ("id", "product", "product_title", "product_slug", "user", "text", "parent", "parent_user", "is_deleted", "status", "is_approved", "rate", "create_date", "replies")
        read_only_fields = fields

    def get_user(self, obj):
        return {
            "id": obj.user_id,
            "username": obj.user.username,
            "first_name": obj.user.first_name,
            "last_name": obj.user.last_name,
        }

    def get_parent_user(self, obj):
        if not obj.parent_id:
            return None
        return {
            "id": obj.parent.user_id,
            "username": obj.parent.user.username,
            "first_name": obj.parent.user.first_name,
            "last_name": obj.parent.user.last_name,
        }

    def get_replies(self, obj):
        replies = obj.children.select_related("user", "product", "parent__user").order_by("create_date", "id")
        return ProductCommentAdminSerializer(replies, many=True, context=self.context).data


class ProductAdminVariantSerializer(serializers.ModelSerializer):
    # Nested updates are handled manually by ProductAdminDetailSerializer.update.
    # Keep the existing ID writable so an edited variant is updated, not recreated.
    id = serializers.IntegerField(required=False)
    # The model's unique constraint still protects SKUs across different variants.
    # Disable DRF's default UniqueValidator because it incorrectly treats the
    # current variant's own SKU as a duplicate during an update.
    sku = serializers.CharField(required=False, allow_blank=True, validators=[])
    attribute_values = serializers.PrimaryKeyRelatedField(
        source="attributes", many=True, queryset=AttributeValue.objects.all(), required=False
    )

    class Meta:
        model = ProductVariant
        fields = ["id", "title", "sku", "price", "inventory", "is_active", "attribute_values"]

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data["title"] = instance.display_title
        return data


class ProductAdminDetailSerializer(serializers.ModelSerializer):
    description = serializers.CharField(required=False, allow_blank=True)

    def validate_description(self, value):
        return sanitize_product_description(value)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data["description"] = sanitize_product_description(data.get("description", ""))
        return data
    category_ids = serializers.PrimaryKeyRelatedField(
        source="category", many=True, queryset=Category.objects.all(), required=False
    )
    product_attribute_ids = serializers.PrimaryKeyRelatedField(source="attributes", many=True, queryset=Attribute.objects.all(), required=False)
    variants = ProductAdminVariantSerializer(many=True, required=False)
    image_url = serializers.SerializerMethodField()
    gallery_images = serializers.SerializerMethodField()
    views_count = serializers.SerializerMethodField()
    favorites_count = serializers.SerializerMethodField()
    purchases_count = serializers.SerializerMethodField()
    average_rating = serializers.SerializerMethodField()

    class Meta:
        model = Product
        fields = [
            "id", "title", "description", "slug", "is_active", "brand",
            "category_ids", "product_attribute_ids", "image_url", "gallery_images", "variants", "views_count", "favorites_count", "purchases_count", "average_rating", "created_date",
        ]
        read_only_fields = ["id", "image_url", "created_date"]

    def get_gallery_images(self, obj):
        request = self.context.get("request")
        return [
            {"id": image.id, "url": request.build_absolute_uri(image.image.url) if request else image.image.url}
            for image in obj.productgallery_set.all()
        ]

    def get_views_count(self, obj):
        from .models import ProductVisit
        return ProductVisit.objects.filter(product=obj).count()

    def get_favorites_count(self, obj):
        return obj.favorited_by.count()

    def get_purchases_count(self, obj):
        from order_module.models import OrderItem
        from django.db.models import Sum
        return OrderItem.objects.filter(product=obj, order__is_paid=True).aggregate(total=Sum("quantity"))["total"] or 0

    def get_average_rating(self, obj):
        from .models import ProductComment
        from django.db.models import Avg
        value = ProductComment.objects.filter(product=obj, is_approved=True, rate__isnull=False).aggregate(avg=Avg("rate"))["avg"]
        return round(value, 1) if value is not None else obj.rating

    def get_image_url(self, obj):
        request = self.context.get("request")
        if not obj.image:
            return None
        return request.build_absolute_uri(obj.image.url) if request else obj.image.url

    def create(self, validated_data):
        categories = validated_data.pop("category", [])
        product_attributes = validated_data.pop("attributes", [])
        variants = validated_data.pop("variants", [])
        product = Product.objects.create(admin=self.context["request"].user, **validated_data)
        product.category.set(categories)
        product.attributes.set(product_attributes)
        for variant_data in variants:
            attributes = variant_data.pop("attributes", [])
            variant = ProductVariant.objects.create(product=product, **variant_data)
            variant.attributes.set(attributes)
            if not (variant.title or "").strip() and variant.display_title:
                variant.title = variant.display_title
                variant.save(update_fields=["title"])
        return product

    def update(self, instance, validated_data):
        categories = validated_data.pop("category", None)
        product_attributes = validated_data.pop("attributes", None)
        variants = validated_data.pop("variants", None)
        for key, value in validated_data.items():
            setattr(instance, key, value)
        instance.save()
        if categories is not None:
            instance.category.set(categories)
        if product_attributes is not None:
            instance.attributes.set(product_attributes)
        if variants is not None:
            submitted_ids = []
            for variant_data in variants:
                attributes = variant_data.pop("attributes", [])
                variant_id = variant_data.pop("id", None)
                if variant_id:
                    variant = instance.variants.get(pk=variant_id)
                    for key, value in variant_data.items():
                        setattr(variant, key, value)
                    variant.save()
                else:
                    variant = ProductVariant.objects.create(product=instance, **variant_data)
                variant.attributes.set(attributes)
                if not (variant.title or "").strip() and variant.display_title:
                    variant.title = variant.display_title
                    variant.save(update_fields=["title"])
                submitted_ids.append(variant.pk)
            instance.variants.exclude(pk__in=submitted_ids).delete()
        return instance


class ProductCommentReportCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductCommentReport
        fields = ("reason",)

    def validate_reason(self, value):
        return value.strip()


class ProductCommentReportAdminSerializer(serializers.ModelSerializer):
    reporter = serializers.SerializerMethodField()
    comment_text = serializers.CharField(source="comment.text", read_only=True)
    product_title = serializers.CharField(source="comment.product.title", read_only=True)
    product_slug = serializers.CharField(source="comment.product.slug", read_only=True)
    comment_status = serializers.CharField(source="comment.status", read_only=True)
    comment_is_deleted = serializers.BooleanField(source="comment.is_deleted", read_only=True)
    comment_user = serializers.CharField(source="comment.user.username", read_only=True)

    class Meta:
        model = ProductCommentReport
        fields = ("id", "comment", "comment_text", "comment_status", "comment_is_deleted", "comment_user", "product_title", "product_slug", "reporter", "reason", "status", "created_at", "reviewed_at")
        read_only_fields = fields

    def get_reporter(self, obj):
        return {"id": obj.reporter_id, "username": obj.reporter.get_username(), "first_name": obj.reporter.first_name, "last_name": obj.reporter.last_name}
