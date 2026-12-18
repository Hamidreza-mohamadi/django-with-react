from django.utils import timezone
from rest_framework import serializers

from .models import Attribute, AttributeValue, Category, Product, ProductGallery, ProductVariant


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
    attribute_values = ProductAttributeSerializer(source="attributes", many=True, read_only=True)
    stock = serializers.IntegerField(source="inventory", read_only=True)
    regular_price = serializers.IntegerField(source="price", read_only=True)
    price = serializers.SerializerMethodField()

    class Meta:
        model = ProductVariant
        fields = ["id", "title", "sku", "price", "regular_price", "stock", "is_active", "attribute_values"]

    def get_price(self, obj):
        return obj.effective_price


class ProductSerializer(serializers.ModelSerializer):
    category = CategorySerializer(many=True, read_only=True)
    name = serializers.CharField(source="title", read_only=True)
    stock = serializers.SerializerMethodField()
    price = serializers.SerializerMethodField()
    compare_price = serializers.SerializerMethodField()
    is_available = serializers.SerializerMethodField()
    views = serializers.IntegerField(read_only=True)
    sales_count = serializers.IntegerField(read_only=True)
    variants = ProductVariantSerializer(many=True, read_only=True)
    gallery_images = serializers.SerializerMethodField()
    images = serializers.SerializerMethodField()

    class Meta:
        model = Product
        exclude = ("favorited_by",)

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


class ProductAdminDetailSerializer(serializers.ModelSerializer):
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
                submitted_ids.append(variant.pk)
            instance.variants.exclude(pk__in=submitted_ids).delete()
        return instance
