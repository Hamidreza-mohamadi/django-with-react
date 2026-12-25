from datetime import timedelta

from django.db import transaction
from django.db.models import Avg, Count, DecimalField, IntegerField, Max, Min, OuterRef, Prefetch, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework import generics, status
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework.filters import OrderingFilter, SearchFilter
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from product_module.filters import ProductFilter
from product_module.models import Attribute, AttributeValue, Category, Product, ProductComment, ProductCommentReport, ProductGallery, ProductVisit
from product_module.serializers import CategorySerializer, ProductSerializer, ProductAdminDetailSerializer, ProductCommentSerializer, ProductCommentAdminSerializer, ProductCommentModerationSerializer, ProductCommentReportCreateSerializer, ProductCommentReportAdminSerializer
from order_module.models import OrderItem


class CategoryListView(generics.ListAPIView):
    serializer_class = CategorySerializer
    queryset = Category.objects.filter(is_active=True).order_by("title")


class ProductFilterOptionsView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        products = Product.objects.filter(is_active=True)
        category = request.query_params.get("category")
        if category:
            products = products.filter(category__slug=category)

        brands = list(
            products.exclude(brand__isnull=True)
            .values_list("brand__title", flat=True)
            .distinct()
            .order_by("brand__title")
        )
        colors = list(
            AttributeValue.objects.filter(
                product_variants__product__in=products,
                product_variants__is_active=True,
                attribute__title__iregex=r"(رنگ|color)",
            )
            .values_list("value", flat=True)
            .distinct()
            .order_by("value")
        )
        # Dynamic product attributes are category-specific. Do not show
        # every attribute across the whole catalog when no category is selected.
        if category:
            category_attributes = Category.objects.filter(
                slug=category, is_active=True
            ).values_list("attributes__id", flat=True)
            attribute_ids = [
                attribute_id for attribute_id in category_attributes
                if attribute_id is not None
            ]
        else:
            attribute_ids = []
        attributes = []
        for attribute in Attribute.objects.filter(id__in=attribute_ids).order_by("title"):
            values = list(
                AttributeValue.objects.filter(
                    product_variants__product__in=products,
                    product_variants__is_active=True,
                    attribute=attribute,
                ).exclude(value="")
                .values_list("value", flat=True)
                .distinct()
                .order_by("value")
            )
            attributes.append({"id": attribute.id, "title": attribute.title, "values": values})
        max_price = (
            products.annotate(
                effective_price=Coalesce(
                    Min("variants__price", filter=Q(variants__is_active=True)), Value(0), output_field=IntegerField()
                )
            ).aggregate(max_price=Max("effective_price"))["max_price"]
            or 0
        )
        return Response(
            {"brands": brands, "colors": colors, "attributes": attributes, "max_price": max_price}
        )


class ProductListPagination(PageNumberPagination):
    page_size = 12
    page_size_query_param = "page_size"
    max_page_size = 48


class ProductListView(generics.ListAPIView):
    serializer_class = ProductSerializer
    queryset = Product.objects.filter(is_active=True)
    filter_backends = [DjangoFilterBackend, SearchFilter, OrderingFilter]
    filterset_class = ProductFilter
    search_fields = ["title", "description"]
    ordering_fields = ["created_date", "current_price", "sales_count", "views", "rating_sort"]
    ordering = ["-created_date"]
    pagination_class = ProductListPagination

    def get_queryset(self):
        paid_units = (
            OrderItem.objects.filter(
                product_id=OuterRef("pk"),
                order__is_paid=True,
            )
            .order_by()
            .values("product_id")
            .annotate(total=Sum("quantity"))
            .values("total")[:1]
        )
        return (
            Product.objects.filter(is_active=True)
            .annotate(
                current_price=Min("variants__price", filter=Q(variants__is_active=True)),
                effective_price=Coalesce(
                    Min("variants__price", filter=Q(variants__is_active=True)), Value(0), output_field=IntegerField()
                ),
                sales_count=Coalesce(
                    Subquery(paid_units, output_field=IntegerField()),
                    Value(0),
                    output_field=IntegerField(),
                ),
                views=Count("productvisit__id", distinct=True),
                rating_sort=Coalesce("rating", Value(0), output_field=DecimalField(max_digits=3, decimal_places=2)),
            )
            .distinct()
        )


class ProductDetailGeneric(generics.RetrieveAPIView):
    permission_classes = [AllowAny]
    queryset = Product.objects.filter(is_active=True).order_by("created_date")
    serializer_class = ProductSerializer
    lookup_field = "slug"

    def get_object(self):
        product = super().get_object()
        self._record_product_view(product)
        return product

    def _record_product_view(self, product):
        # Count a visitor once per product in a 30-minute window, rather than
        # inflating popularity on refreshes and repeated API calls from SSR.
        now = timezone.now()
        ip_address = self.request.META.get("REMOTE_ADDR", "")[:100] or "unknown"
        recent_visits = ProductVisit.objects.filter(
            product=product,
            viewed_at__gte=now - timedelta(minutes=30),
        )
        visitor_key = self.request.headers.get("X-Visitor-ID", "")[:64]
        if self.request.user.is_authenticated:
            recent_visits = recent_visits.filter(user=self.request.user)
            visitor = self.request.user
            visitor_key = ""
        else:
            visitor = None
            if visitor_key:
                recent_visits = recent_visits.filter(user__isnull=True, visitor_key=visitor_key)
            else:
                recent_visits = recent_visits.filter(user__isnull=True, ip_address=ip_address)

        if not recent_visits.exists():
            ProductVisit.objects.create(
                product=product,
                user=visitor,
                ip_address=ip_address,
                visitor_key=visitor_key,
                viewed_at=now,
            )


def _refresh_product_rating(product_id):
    """Persist the average of approved, active, top-level customer ratings."""
    average = ProductComment.objects.filter(
        product_id=product_id,
        parent__isnull=True,
        status=ProductComment.Status.APPROVED,
        is_deleted=False,
        rate__gte=1,
        rate__lte=5,
    ).aggregate(value=Avg("rate"))["value"]
    Product.objects.filter(pk=product_id).update(rating=average)


class ProductCommentListCreateView(APIView):
    permission_classes = [AllowAny]

    def get(self, request, product_id):
        product = Product.objects.filter(pk=product_id, is_active=True).first()
        if product is None:
            return Response({"detail": "محصول پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
        rows = list(ProductComment.objects.filter(product=product).values_list("id", "parent_id", "status", "is_deleted"))
        parent_map = {comment_id: parent_id for comment_id, parent_id, _status, _deleted in rows}
        status_map = {comment_id: comment_status for comment_id, _parent, comment_status, _deleted in rows}
        deleted_map = {comment_id: is_deleted for comment_id, _parent, _status, is_deleted in rows}
        placeholder_ids = set()
        for comment_id, _parent, comment_status, is_deleted in rows:
            if comment_status != ProductComment.Status.APPROVED or is_deleted:
                continue
            current_parent_id = parent_map.get(comment_id)
            visited = set()
            while current_parent_id and current_parent_id not in visited:
                visited.add(current_parent_id)
                if status_map.get(current_parent_id) != ProductComment.Status.APPROVED or deleted_map.get(current_parent_id, False):
                    placeholder_ids.add(current_parent_id)
                current_parent_id = parent_map.get(current_parent_id)
        comments = ProductComment.objects.filter(product=product).filter(
            Q(status=ProductComment.Status.APPROVED, is_deleted=False) | Q(id__in=placeholder_ids)
        ).select_related("user", "parent__user").order_by("create_date", "id")
        return Response(ProductCommentSerializer(
            comments, many=True, context={"public_placeholder_ids": placeholder_ids}
        ).data)

    def post(self, request, product_id):
        if not request.user.is_authenticated:
            raise PermissionDenied("برای ثبت نظر ابتدا وارد حساب کاربری شوید.")
        product = Product.objects.filter(pk=product_id, is_active=True).first()
        if product is None:
            return Response({"detail": "محصول پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
        serializer = ProductCommentSerializer(
            data=request.data, context={"product": product}
        )
        serializer.is_valid(raise_exception=True)
        parent = serializer.validated_data.get("parent")
        rate = serializer.validated_data.get("rate")
        if rate is not None and parent is not None:
            return Response({"detail": "امتیاز فقط برای نظر اصلی ثبت می‌شود."}, status=status.HTTP_400_BAD_REQUEST)
        if rate is not None and not OrderItem.objects.filter(
            product=product, order__user=request.user, order__is_paid=True
        ).exists():
            return Response({"detail": "فقط کاربری که این محصول را خریده است می‌تواند امتیاز بدهد."}, status=status.HTTP_403_FORBIDDEN)

        with transaction.atomic():
            previous_rating = None
            if rate is not None:
                previous_rating = ProductComment.objects.filter(
                    product=product, user=request.user, parent__isnull=True,
                    rate__isnull=False,
                ).order_by("-create_date", "-id").first()
            comment = serializer.save(
                product=product, user=request.user, is_approved=False,
                status=ProductComment.Status.PENDING, is_deleted=False,
                rate=None if previous_rating else rate,
            )
            if previous_rating:
                previous_rating.rate = rate
                previous_rating.save(update_fields=["rate"])
                _refresh_product_rating(product.id)
        return Response(
            ProductCommentSerializer(comment).data,
            status=status.HTTP_201_CREATED,
        )


class FavoritesView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        favorites = Product.objects.filter(
            favorited_by=request.user,
            is_active=True,
        ).order_by("-created_date")
        serializer = ProductSerializer(
            favorites, many=True, context={"request": request}
        )
        return Response(serializer.data)

    def post(self, request):
        product_id = request.data.get("product_id")
        if not product_id:
            return Response(
                {"detail": "شناسه محصول الزامی است."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        product = Product.objects.filter(pk=product_id, is_active=True).first()
        if product is None:
            return Response(
                {"detail": "محصول پیدا نشد یا غیرفعال است."},
                status=status.HTTP_404_NOT_FOUND,
            )
        product.favorited_by.add(request.user)
        return Response(
            ProductSerializer(product, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )

    def delete(self, request):
        product_id = request.query_params.get("product_id") or request.data.get("product_id")
        if not product_id:
            return Response(
                {"detail": "شناسه محصول الزامی است."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        product = Product.objects.filter(pk=product_id).first()
        if product is not None:
            product.favorited_by.remove(request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)


class ProductAdminListPagination(PageNumberPagination):
    page_size = 12
    page_size_query_param = "page_size"
    max_page_size = 48


def _require_product_admin(user):
    allowed_groups = ("نویسنده", "ویراستار", "ناشر", "مدیر محتوا")
    if not (user.is_authenticated and (user.is_superuser or user.is_staff or user.groups.filter(name__in=allowed_groups).exists())):
        from rest_framework.exceptions import PermissionDenied
        raise PermissionDenied("شما مجوز دسترسی به مدیریت محصولات را ندارید.")




class ProductAdminCommentsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        _require_product_admin(request.user)
        comments = ProductComment.objects.select_related("product", "user", "parent", "parent__user")
        product_id = request.query_params.get("product")
        if product_id:
            if not product_id.isdigit():
                from rest_framework.exceptions import ValidationError
                raise ValidationError({"product": "شناسه محصول معتبر نیست."})
            comments = comments.filter(product_id=int(product_id))

        stats = comments.filter(is_deleted=False).values("status").annotate(total=Count("id"))
        counts = {
            "pending": 0, "approved": 0, "rejected": 0,
            "deleted": comments.filter(is_deleted=True).count(), "total": 0,
            "rated": comments.filter(is_deleted=False, status=ProductComment.Status.APPROVED, rate__isnull=False).count(),
        }
        for item in stats:
            counts[item["status"]] = item["total"]
            counts["total"] += item["total"]

        matching = comments
        selected_status = request.query_params.get("status")
        if selected_status == "deleted":
            matching = matching.filter(is_deleted=True)
        elif selected_status in ProductComment.Status.values:
            matching = matching.filter(status=selected_status, is_deleted=False)
        elif selected_status == "replies":
            matching = matching.filter(parent__isnull=False, is_deleted=False)
        elif selected_status == "top":
            matching = matching.filter(parent__isnull=True, is_deleted=False)

        search = request.query_params.get("search", "").strip()
        if search:
            matching = matching.filter(
                Q(text__icontains=search)
                | Q(user__username__icontains=search)
                | Q(user__first_name__icontains=search)
                | Q(user__last_name__icontains=search)
                | Q(product__title__icontains=search)
            )

        matched_ids = set(matching.values_list("id", flat=True))
        parent_map = dict(ProductComment.objects.values_list("id", "parent_id"))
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

        reply_queryset = ProductComment.objects.select_related("user", "product", "parent__user")
        if selected_status in ProductComment.Status.values:
            reply_queryset = reply_queryset.filter(is_deleted=False)
        roots = ProductComment.objects.filter(parent__isnull=True, id__in=root_ids)
        if selected_status in ProductComment.Status.values:
            roots = roots.filter(is_deleted=False)
        roots = roots.select_related("product", "user").prefetch_related(
            Prefetch("children", queryset=reply_queryset.order_by("create_date", "id"))
        ).order_by("-create_date", "-id")

        paginator = ProductAdminListPagination()
        paginator.page_size = 20
        page = paginator.paginate_queryset(roots, request, view=self)
        response = paginator.get_paginated_response(
            ProductCommentAdminSerializer(page, many=True, context={"request": request}).data
        )
        response.data["stats"] = counts
        response.data["products"] = list(Product.objects.order_by("title").values("id", "title")[:300])
        return response

    def patch(self, request, pk):
        _require_product_admin(request.user)
        comment = ProductComment.objects.filter(pk=pk).first()
        if comment is None:
            return Response({"detail": "دیدگاه پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
        serializer = ProductCommentModerationSerializer(comment, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        comment = serializer.save()
        _refresh_product_rating(comment.product_id)
        return Response(ProductCommentAdminSerializer(comment).data)

    def delete(self, request, pk):
        _require_product_admin(request.user)
        comment = ProductComment.objects.filter(pk=pk).first()
        if comment is None:
            return Response({"detail": "دیدگاه پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
        if not comment.is_deleted:
            comment.is_deleted = True
            comment.save(update_fields=["is_deleted"])
            _refresh_product_rating(comment.product_id)
        return Response(status=status.HTTP_204_NO_CONTENT)


class ProductAdminListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        _require_product_admin(request.user)
        paid_units = (
            OrderItem.objects.filter(product_id=OuterRef("pk"), order__is_paid=True)
            .order_by().values("product_id").annotate(total=Sum("quantity")).values("total")[:1]
        )
        products = Product.objects.select_related("brand").prefetch_related(
            "category", "variants__discounted"
        ).annotate(
            admin_sales=Coalesce(Subquery(paid_units, output_field=IntegerField()), Value(0), output_field=IntegerField()),
            admin_views=Count("productvisit__id", distinct=True),
            admin_price=Coalesce(Min("variants__price", filter=Q(variants__is_active=True)), Value(0), output_field=IntegerField()),
        ).order_by("-created_date", "-id")

        search = request.query_params.get("search", "").strip()
        if search:
            products = products.filter(
                Q(title__icontains=search)
                | Q(slug__icontains=search)
                | Q(variants__sku__icontains=search)
            ).distinct()

        selected_status = request.query_params.get("status", "all")
        if selected_status == "active":
            products = products.filter(is_active=True)
        elif selected_status in ("inactive", "draft", "archived"):
            products = products.filter(is_active=False)
        elif selected_status == "low_stock":
            products = products.filter(
                variants__is_active=True
            ).values("pk").annotate(
                total_stock=Sum("variants__inventory")
            ).filter(total_stock__gt=0, total_stock__lte=5).values_list("pk", flat=True)
            products = products.model.objects.filter(pk__in=products).select_related("brand").prefetch_related("category", "variants__discounted").order_by("-created_date", "-id")
        elif selected_status == "out_of_stock":
            products = products.annotate(
                total_stock=Coalesce(Sum("variants__inventory", filter=Q(variants__is_active=True)), Value(0), output_field=IntegerField())
            ).filter(total_stock=0)

        category = request.query_params.get("category")
        if category:
            products = products.filter(category__id=category)
        brand = request.query_params.get("brand")
        if brand:
            products = products.filter(brand__id=brand)

        ordering = request.query_params.get("ordering", "-created_date")
        ordering_map = {
            "-created_date": ("-created_date", "-id"),
            "created_date": ("created_date", "id"),
            "title": ("title", "id"),
            "-title": ("-title", "-id"),
            "-price": ("-admin_price", "-id"),
            "price": ("admin_price", "id"),
            "-sales": ("-admin_sales", "-id"),
            "-views": ("-admin_views", "-id"),
        }
        products = products.order_by(*ordering_map.get(ordering, ("-created_date", "-id"))).distinct()

        all_products = Product.objects.all()
        stats = {
            "total": all_products.count(),
            "active": all_products.filter(is_active=True).count(),
            "inactive": all_products.filter(is_active=False).count(),
            "low_stock": Product.objects.filter(variants__is_active=True).values("pk").annotate(
                total_stock=Sum("variants__inventory")
            ).filter(total_stock__gt=0, total_stock__lte=5).count(),
            "out_of_stock": Product.objects.annotate(
                total_stock=Coalesce(Sum("variants__inventory", filter=Q(variants__is_active=True)), Value(0), output_field=IntegerField())
            ).filter(total_stock=0).count(),
        }

        paginator = ProductAdminListPagination()
        page = paginator.paginate_queryset(products, request, view=self)
        results = []
        for product in page:
            variants = [variant for variant in product.variants.all() if variant.is_active]
            stock = sum(variant.inventory for variant in variants)
            prices = [variant.effective_price for variant in variants]
            image = request.build_absolute_uri(product.image.url) if product.image else None
            results.append({
                "id": product.pk,
                "title": product.title,
                "slug": product.slug,
                "image": image,
                "categories": [{"id": item.pk, "title": item.title} for item in product.category.all()],
                "brand": product.brand.title if product.brand else None,
                "price": min(prices) if prices else None,
                "stock": stock,
                "sku": variants[0].sku if len(variants) == 1 else None,
                "variants_count": len(variants),
                "is_active": product.is_active,
                "created_date": product.created_date,
            })
        response = paginator.get_paginated_response(results)
        response.data["stats"] = stats
        response.data["categories"] = list(Category.objects.filter(is_active=True).order_by("title").values("id", "title"))
        from product_module.models import Brand
        response.data["brands"] = list(Brand.objects.filter(is_active=True).order_by("title").values("id", "title"))
        return response


class ProductAdminDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get_object(self, pk):
        _require_product_admin(self.request.user)
        return Product.objects.prefetch_related("category", "variants__attributes").filter(pk=pk).first()

    def get(self, request, pk):
        product = self.get_object(pk)
        if product is None:
            return Response({"detail": "محصول پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
        return Response(ProductAdminDetailSerializer(product, context={"request": request}).data)

    def post(self, request):
        _require_product_admin(request.user)
        serializer = ProductAdminDetailSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        product = serializer.save()
        return Response(ProductAdminDetailSerializer(product, context={"request": request}).data, status=status.HTTP_201_CREATED)

    def patch(self, request, pk):
        product = self.get_object(pk)
        if product is None:
            return Response({"detail": "محصول پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
        serializer = ProductAdminDetailSerializer(product, data=request.data, partial=True, context={"request": request})
        serializer.is_valid(raise_exception=True)
        product = serializer.save()
        return Response(ProductAdminDetailSerializer(product, context={"request": request}).data)


class ProductAdminTaxonomyView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        _require_product_admin(request.user)
        from product_module.models import Brand
        return Response({
            "brands": list(Brand.objects.order_by("title").values("id", "title", "url", "about", "is_active")),
            "categories": [{"id": category.id, "title": category.title, "parent": category.parent_id, "slug": category.slug, "about": category.about, "is_active": category.is_active, "attribute_ids": list(category.attributes.values_list("id", flat=True))} for category in Category.objects.order_by("title")],
            "attributes": list(Attribute.objects.order_by("title").values("id", "title")),
            "attribute_values": list(AttributeValue.objects.select_related("attribute").order_by("attribute__title", "value").values("id", "attribute_id", "attribute__title", "value")),
        })

    def post(self, request):
        _require_product_admin(request.user)
        kind = request.data.get("kind")
        title = str(request.data.get("title", request.data.get("value", ""))).strip()
        if kind != "attribute_value" and not title:
            return Response({"detail": "عنوان الزامی است."}, status=status.HTTP_400_BAD_REQUEST)
        from product_module.models import Brand
        if kind == "update_category":
            category_id = request.data.get("category_id")
            category = Category.objects.filter(pk=category_id).first()
            if not category:
                return Response({"detail": "دسته‌بندی پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
            parent_id = request.data.get("parent_id")
            if parent_id == category.id:
                return Response({"detail": "دسته‌بندی نمی‌تواند والد خودش باشد."}, status=status.HTTP_400_BAD_REQUEST)
            parent = Category.objects.filter(pk=parent_id).first() if parent_id else None
            ancestor = parent
            while ancestor:
                if ancestor.pk == category.pk:
                    return Response({"detail": "انتخاب این والد باعث ایجاد چرخه در درخت دسته‌بندی می‌شود."}, status=status.HTTP_400_BAD_REQUEST)
                ancestor = ancestor.parent
            category.title = title
            category.slug = str(request.data.get("slug", category.slug)).strip()
            category.about = str(request.data.get("about", category.about)).strip()
            category.is_active = bool(request.data.get("is_active", category.is_active))
            category.parent = parent
            category.save()
            category.attributes.set(request.data.get("attribute_ids", []))
            return Response({"id": category.id, "title": category.title})
        if kind == "update_brand":
            brand = Brand.objects.filter(pk=request.data.get("brand_id")).first()
            if not brand:
                return Response({"detail": "برند پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
            brand.title = title
            brand.url = str(request.data.get("url", brand.url)).strip()
            brand.about = str(request.data.get("about", brand.about)).strip()
            brand.is_active = bool(request.data.get("is_active", brand.is_active))
            brand.save()
            return Response({"id": brand.id, "title": brand.title, "url": brand.url, "about": brand.about, "is_active": brand.is_active})
        if kind == "brand":
            brand, created = Brand.objects.get_or_create(title=title, defaults={"url": title.lower().replace(" ", "-")})
            return Response({"id": brand.id, "title": brand.title, "url": brand.url, "about": brand.about, "is_active": brand.is_active}, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)
        if kind == "category":
            category, created = Category.objects.get_or_create(title=title, defaults={"slug": title.lower().replace(" ", "-")})
            return Response({"id": category.id, "title": category.title, "parent": category.parent_id}, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)
        if kind == "attribute":
            attribute, created = Attribute.objects.get_or_create(title=title)
            return Response({"id": attribute.id, "title": attribute.title}, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)
        if kind == "update_attribute":
            attribute = Attribute.objects.filter(pk=request.data.get("attribute_id")).first()
            if not attribute:
                return Response({"detail": "ویژگی پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
            if Attribute.objects.exclude(pk=attribute.pk).filter(title=title).exists():
                return Response({"detail": "ویژگی دیگری با این نام وجود دارد."}, status=status.HTTP_400_BAD_REQUEST)
            attribute.title = title
            attribute.save(update_fields=["title"])
            return Response({"id": attribute.id, "title": attribute.title})
        if kind in ("assign_attribute", "unassign_attribute"):
            attribute_id = request.data.get("attribute_id")
            category_ids = request.data.get("category_ids", [])
            attribute = Attribute.objects.filter(id=attribute_id).first()
            if not attribute or not category_ids:
                return Response({"detail": "ویژگی و حداقل یک دسته‌بندی را انتخاب کنید."}, status=status.HTTP_400_BAD_REQUEST)
            for category in Category.objects.filter(id__in=category_ids):
                if kind == "assign_attribute":
                    category.attributes.add(attribute)
                else:
                    category.attributes.remove(attribute)
            return Response({"id": attribute.id, "title": attribute.title})
        if kind == "attribute_value":
            attribute_id = request.data.get("attribute_id")
            value = str(request.data.get("value", "")).strip()
            if not attribute_id or not value:
                return Response({"detail": "ویژگی و مقدار الزامی هستند."}, status=status.HTTP_400_BAD_REQUEST)
            item, created = AttributeValue.objects.get_or_create(attribute_id=attribute_id, value=value)
            return Response({"id": item.id, "attribute_id": item.attribute_id, "value": item.value}, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)
        if kind == "update_attribute_value":
            item = AttributeValue.objects.filter(pk=request.data.get("attribute_value_id")).first()
            value = str(request.data.get("value", "")).strip()
            if not item:
                return Response({"detail": "مقدار ویژگی پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
            if not value:
                return Response({"detail": "مقدار ویژگی الزامی است."}, status=status.HTTP_400_BAD_REQUEST)
            if AttributeValue.objects.exclude(pk=item.pk).filter(attribute_id=item.attribute_id, value=value).exists():
                return Response({"detail": "این مقدار برای ویژگی انتخاب‌شده از قبل وجود دارد."}, status=status.HTTP_400_BAD_REQUEST)
            item.value = value
            item.save(update_fields=["value"])
            return Response({"id": item.id, "attribute_id": item.attribute_id, "value": item.value})
        return Response({"detail": "نوع داده نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)


class ProductAdminImageView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        _require_product_admin(request.user)
        product = Product.objects.filter(pk=pk).first()
        if product is None:
            return Response({"detail": "محصول پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
        image = request.FILES.get("image")
        if not image or not image.content_type.startswith("image/") or image.size > 8 * 1024 * 1024:
            return Response({"detail": "تصویر معتبر با حجم حداکثر ۸ مگابایت انتخاب کنید."}, status=status.HTTP_400_BAD_REQUEST)
        product.image = image
        product.save(update_fields=["image"])
        return Response({"image_url": request.build_absolute_uri(product.image.url)})


class ProductAdminGalleryView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        _require_product_admin(request.user)
        product = Product.objects.filter(pk=pk).first()
        if product is None:
            return Response({"detail": "محصول پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
        image = request.FILES.get("image")
        if not image or not getattr(image, "content_type", "").startswith("image/") or image.size > 8 * 1024 * 1024:
            return Response({"detail": "تصویر معتبر با حجم حداکثر ۸ مگابایت انتخاب کنید."}, status=status.HTTP_400_BAD_REQUEST)
        gallery_image = ProductGallery.objects.create(product=product, image=image)
        return Response({
            "id": gallery_image.id,
            "url": request.build_absolute_uri(gallery_image.image.url),
        }, status=status.HTTP_201_CREATED)

    def delete(self, request, pk, image_id):
        _require_product_admin(request.user)
        gallery_image = ProductGallery.objects.filter(product_id=pk, pk=image_id).first()
        if gallery_image is None:
            return Response({"detail": "تصویر گالری پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
        gallery_image.image.delete(save=False)
        gallery_image.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ProductAdminAttributeSearchView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        _require_product_admin(request.user)
        search = request.query_params.get("search", "").strip()
        limit = min(max(int(request.query_params.get("limit", 20) or 20), 1), 20)
        if len(search) < 1:
            return Response({"count": 0, "results": []})
        qs = Attribute.objects.filter(title__icontains=search).order_by("title")
        count = qs.count()
        return Response({"count": count, "results": list(qs[:limit].values("id", "title"))})


class ProductAdminCategoryDeleteView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, pk):
        _require_product_admin(request.user)
        category = Category.objects.filter(pk=pk).first()
        if category is None:
            return Response({"detail": "دسته‌بندی پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
        if category.category_set.exists():
            return Response({"detail": "ابتدا زیر‌دسته‌های این دسته را منتقل یا حذف کنید."}, status=status.HTTP_400_BAD_REQUEST)
        category.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ProductAdminBrandDeleteView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, pk):
        _require_product_admin(request.user)
        from django.db.models.deletion import ProtectedError
        from product_module.models import Brand
        brand = Brand.objects.filter(pk=pk).first()
        if brand is None:
            return Response({"detail": "برند پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
        try:
            brand.delete()
        except ProtectedError:
            return Response({"detail": "این برند به محصولات متصل است؛ ابتدا برند محصولات را تغییر دهید."}, status=status.HTTP_400_BAD_REQUEST)
        return Response(status=status.HTTP_204_NO_CONTENT)


class ProductAdminAttributeDeleteView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, pk):
        _require_product_admin(request.user)
        attribute = Attribute.objects.filter(pk=pk).first()
        if attribute is None:
            return Response({"detail": "ویژگی پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
        if attribute.category_set.exists() or attribute.products.exists() or attribute.values.filter(product_variants__isnull=False).exists():
            return Response({"detail": "این ویژگی در دسته‌بندی، محصول یا تنوع محصولات استفاده شده است؛ ابتدا ارتباط‌های آن را حذف کنید."}, status=status.HTTP_400_BAD_REQUEST)
        attribute.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ProductAdminAttributeValueDeleteView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, pk):
        _require_product_admin(request.user)
        value = AttributeValue.objects.filter(pk=pk).first()
        if value is None:
            return Response({"detail": "مقدار ویژگی پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
        if value.product_variants.exists():
            return Response({"detail": "این مقدار در تنوع یک یا چند محصول استفاده شده و قابل حذف نیست."}, status=status.HTTP_400_BAD_REQUEST)
        value.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class ProductCommentReportCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        comment = ProductComment.objects.filter(
            pk=pk, status=ProductComment.Status.APPROVED, is_deleted=False
        ).select_related("user").first()
        if comment is None:
            return Response({"detail": "دیدگاه پیدا نشد یا قابل گزارش نیست."}, status=status.HTTP_404_NOT_FOUND)
        if comment.user_id == request.user.id:
            from rest_framework.exceptions import ValidationError
            raise ValidationError("نمی‌توانید دیدگاه خودتان را گزارش کنید.")
        if ProductCommentReport.objects.filter(comment=comment, reporter=request.user).exists():
            from rest_framework.exceptions import ValidationError
            raise ValidationError("این دیدگاه را قبلاً گزارش کرده‌اید.")
        serializer = ProductCommentReportCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        from django.db import IntegrityError, transaction
        try:
            with transaction.atomic():
                report = serializer.save(comment=comment, reporter=request.user)
        except IntegrityError:
            from rest_framework.exceptions import ValidationError
            raise ValidationError("این دیدگاه را قبلاً گزارش کرده‌اید.")
        return Response({"id": report.id, "detail": "گزارش شما ثبت شد و برای بررسی ارسال شد."}, status=status.HTTP_201_CREATED)


class ProductCommentReportListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        _require_product_admin(request.user)
        reports = ProductCommentReport.objects.select_related(
            "comment__product", "comment__user", "reporter"
        ).order_by("-created_at", "-id")
        selected_status = request.query_params.get("status", "pending")
        if selected_status in ProductCommentReport.Status.values:
            reports = reports.filter(status=selected_status)
        elif selected_status != "all":
            from rest_framework.exceptions import ValidationError
            raise ValidationError({"status": "وضعیت گزارش معتبر نیست."})
        search = request.query_params.get("search", "").strip()
        if search:
            reports = reports.filter(
                Q(reason__icontains=search)
                | Q(comment__text__icontains=search)
                | Q(reporter__username__icontains=search)
                | Q(comment__product__title__icontains=search)
            )
        paginator = ProductAdminListPagination()
        paginator.page_size = 20
        page = paginator.paginate_queryset(reports, request, view=self)
        return paginator.get_paginated_response(ProductCommentReportAdminSerializer(page, many=True).data)


class ProductCommentReportDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, pk):
        _require_product_admin(request.user)
        report = ProductCommentReport.objects.filter(pk=pk).first()
        if report is None:
            return Response({"detail": "گزارش پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
        selected_status = request.data.get("status")
        if selected_status not in (
            ProductCommentReport.Status.REVIEWED,
            ProductCommentReport.Status.DISMISSED,
            ProductCommentReport.Status.PENDING,
        ):
            from rest_framework.exceptions import ValidationError
            raise ValidationError({"status": "وضعیت گزارش معتبر نیست."})
        report.status = selected_status
        report.reviewed_by = request.user if selected_status != ProductCommentReport.Status.PENDING else None
        report.reviewed_at = timezone.now() if selected_status != ProductCommentReport.Status.PENDING else None
        report.save(update_fields=["status", "reviewed_by", "reviewed_at"])
        return Response(ProductCommentReportAdminSerializer(report).data)
