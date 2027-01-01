from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.core.paginator import Paginator
from django.db.models import Q
from django.utils import timezone
from rest_framework import generics, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from product_module.models import ProductVariant
from .models import Order, OrderItem, PostalAddress, OrderStatusHistory, PaymentEvent, Shipment, ShipmentItem
from account_module.models import User
from .serializers import OrderQuoteSerializer, OrderSerializer, CheckoutSerializer


def get_effective_variant_price(variant):
    """Use the sellable variant's effective price, including its discount."""
    return variant.effective_price

def resolve_variant(item, *, lock=False):
    """Resolve a requested SKU; product_id is supported only for single-variant products."""
    queryset = ProductVariant.objects.select_related("product", "product__discounted")
    if lock:
        queryset = queryset.select_for_update()

    if item.get("variant_id"):
        variant = queryset.filter(
            pk=item["variant_id"], is_active=True, product__is_active=True
        ).first()
        if variant is None:
            raise ValueError("تنوع انتخاب‌شده وجود ندارد یا غیرفعال است.")
        return variant

    product_id = item.get("product_id")
    variants = list(
        queryset.filter(product_id=product_id, is_active=True, product__is_active=True)
        .order_by("id")[:2]
    )
    if not variants:
        raise ValueError("محصول وجود ندارد یا تنوع فعالی برای آن تعریف نشده است.")
    if len(variants) != 1:
        raise ValueError("برای این محصول چند تنوع وجود دارد؛ لطفاً یک تنوع مشخص انتخاب کنید.")
    return variants[0]


def variant_display_name(variant):
    values = list(
        variant.attributes.select_related("attribute").order_by("attribute__title")
    )
    suffix = variant.display_title
    has_multiple_variants = variant.product.variants.count() > 1
    return f"{variant.product.title} ({suffix})" if has_multiple_variants and suffix else variant.product.title


class OrderQuoteView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = OrderQuoteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        quoted_items = []
        subtotal = 0
        original_subtotal = 0

        try:
            for item in serializer.validated_data["items"]:
                variant = resolve_variant(item)
                quantity = item["quantity"]
                if quantity > variant.inventory:
                    return Response(
                        {"detail": f"موجودی «{variant_display_name(variant)}» کافی نیست."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                unit_price = get_effective_variant_price(variant)
                if unit_price < 0:
                    return Response(
                        {"detail": f"قیمت «{variant_display_name(variant)}» معتبر نیست."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                regular_unit_price = variant.price
                line_total = unit_price * quantity
                line_discount = max(0, regular_unit_price - unit_price) * quantity
                subtotal += line_total
                original_subtotal += regular_unit_price * quantity
                quoted_items.append({
                    "product_id": variant.product_id,
                    "variant_id": variant.pk,
                    "name": variant_display_name(variant),
                    "quantity": quantity,
                    "regular_unit_price": regular_unit_price,
                    "unit_price": unit_price,
                    "line_discount": line_discount,
                    "line_total": line_total,
                })
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        discount_total = max(0, original_subtotal - subtotal)
        shipping_cost = settings.ORDER_SHIPPING_COST
        return Response({
            "items": quoted_items,
            "original_subtotal": original_subtotal,
            "discount_total": discount_total,
            "subtotal": subtotal,
            "shipping_cost": shipping_cost,
            "total": subtotal + shipping_cost,
            "currency": "TOMAN",
        })


class OrderListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        orders = (
            Order.objects.filter(user=request.user)
            .select_related("postaladdress")
            .prefetch_related(
                "orderitem_set__product",
                "orderitem_set__variant__attributes__attribute", "shipments__items__order_item__product",
                "status_history__changed_by", "payment_events",
            )
            .order_by("-created_at", "-id")
        )
        return Response(OrderSerializer(orders, many=True, context={"request": request}).data)

    @transaction.atomic
    def post(self, request):
        checkout = CheckoutSerializer(data=request.data)
        checkout.is_valid(raise_exception=True)
        data = checkout.validated_data

        resolved = []
        try:
            for item in data["items"]:
                variant = resolve_variant(item, lock=True)
                resolved.append((variant, item["quantity"]))
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        for variant, quantity in resolved:
            if quantity > variant.inventory:
                return Response(
                    {"detail": f"موجودی «{variant_display_name(variant)}» کافی نیست."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if get_effective_variant_price(variant) < 0:
                return Response(
                    {"detail": f"قیمت «{variant_display_name(variant)}» معتبر نیست."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        order = Order.objects.create(
            user=request.user,
            is_paid=False,
            status=Order.Status.PENDING,
            expires_at=timezone.now() + timedelta(minutes=settings.ORDER_PAYMENT_WINDOW_MINUTES),
        )
        OrderStatusHistory.objects.create(
            order=order, from_status="", to_status=Order.Status.PENDING,
            changed_by=request.user, note="سفارش ثبت شد.",
        )
        address_data = dict(data["shipping_address"])
        PostalAddress.objects.create(
            order=order, shipping_cost=settings.ORDER_SHIPPING_COST, **address_data
        )

        for variant, quantity in resolved:
            unit_price = get_effective_variant_price(variant)
            OrderItem.objects.create(
                order=order,
                product=variant.product,
                variant=variant,
                quantity=quantity,
                unit_price=unit_price,
                final_price=unit_price * quantity,
                final_discount=max(0, variant.price - unit_price) * quantity,
                product_name_snapshot=variant.product.title,
                sku_snapshot=variant.sku,
                variant_title_snapshot=variant.display_title,
                variant_attributes_snapshot=[
                    {"title": value.attribute.title, "value": value.value}
                    for value in variant.attributes.select_related("attribute").all()
                ],
            )
            variant.inventory -= quantity
            variant.save(update_fields=["inventory"])

        order.refresh_from_db()
        return Response(
            OrderSerializer(order, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )


class OrderDetailView(generics.RetrieveAPIView):
    serializer_class = OrderSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return (
            Order.objects.filter(user=self.request.user)
            .select_related("postaladdress")
            .prefetch_related("orderitem_set__product", "orderitem_set__variant__attributes__attribute", "shipments__items__order_item__product", "status_history__changed_by", "payment_events")
        )


class CancelOrderView(APIView):
    permission_classes = [IsAuthenticated]

    @transaction.atomic
    def post(self, request, pk):
        try:
            order = (
                Order.objects.select_for_update()
                .prefetch_related("orderitem_set__product", "orderitem_set__variant")
                .get(pk=pk, user=request.user)
            )
        except Order.DoesNotExist:
            return Response({"detail": "سفارش پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)

        if order.is_paid or order.status != Order.Status.PENDING:
            return Response(
                {"detail": "فقط سفارش پرداخت‌نشده و در انتظار پرداخت قابل لغو است."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        for item in order.orderitem_set.all():
            if item.variant_id:
                variant = ProductVariant.objects.select_for_update().filter(pk=item.variant_id).first()
                if variant:
                    variant.inventory += item.quantity
                    variant.save(update_fields=["inventory"])

        previous_status = order.status
        order.status = Order.Status.CANCELLED
        order.save(update_fields=["status", "updated_at"])
        OrderStatusHistory.objects.create(
            order=order, from_status=previous_status, to_status=Order.Status.CANCELLED,
            changed_by=request.user, note="سفارش توسط مشتری لغو شد.",
        )
        return Response(OrderSerializer(order, context={"request": request}).data)


class SimulateOrderPaymentView(APIView):
    """Development-only fake payment to exercise the paid-order sales ranking."""
    permission_classes = [IsAuthenticated]

    @transaction.atomic
    def post(self, request, pk):
        if not settings.DEBUG:
            from django.http import Http404
            raise Http404

        try:
            order = Order.objects.select_for_update().get(pk=pk, user=request.user)
        except Order.DoesNotExist:
            return Response({"detail": "سفارش پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)

        if order.is_paid:
            return Response(
                {"detail": "این سفارش قبلاً پرداخت شده است."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if order.status != Order.Status.PENDING:
            return Response(
                {"detail": "فقط سفارش در انتظار پرداخت قابل پرداخت آزمایشی است."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if order.expires_at and order.expires_at <= timezone.now():
            return Response(
                {"detail": "مهلت سفارش تمام شده است؛ سفارش جدید ثبت کنید."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        previous_status = order.status
        order.is_paid = True
        order.status = Order.Status.CONFIRMED
        order.pay_date = timezone.localdate()
        order.save(update_fields=["is_paid", "status", "pay_date", "updated_at"])
        OrderStatusHistory.objects.create(
            order=order, from_status=previous_status, to_status=Order.Status.CONFIRMED,
            changed_by=request.user, note="پرداخت آزمایشی با موفقیت ثبت شد.",
        )
        PaymentEvent.objects.create(
            order=order, status=PaymentEvent.Status.SUCCEEDED,
            provider="development-simulator", amount=order.calculate_total_price(),
            currency="TOMAN", raw_response={"simulated": True},
        )
        return Response(OrderSerializer(order, context={"request": request}).data)


class AdminCustomerInsightsView(APIView):
    """Admin-only customer order history and paid-customer value metrics."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not (request.user.is_staff or request.user.is_superuser or getattr(request.user, "manage_users", False)):
            return Response({"detail": "شما اجازه مشاهده آمار مشتریان را ندارید."}, status=status.HTTP_403_FORBIDDEN)

        search = request.query_params.get("search", "").strip()
        selected_user_id = request.query_params.get("user_id")
        users = User.objects.filter(order__is_paid=True).distinct()
        if search:
            users = users.filter(
                Q(username__icontains=search) |
                Q(email__icontains=search) |
                Q(first_name__icontains=search) |
                Q(last_name__icontains=search)
            )
        users = users.order_by("id")
        page = Paginator(users, 25).get_page(request.query_params.get("page", 1))

        customers = []
        for user in page.object_list:
            paid_orders = Order.objects.filter(user=user, is_paid=True).prefetch_related("orderitem_set")
            total_spent = sum(order.calculate_total_price() for order in paid_orders)
            customers.append({
                "id": user.id,
                "username": user.get_username(),
                "full_name": " ".join(part for part in [user.first_name, user.last_name] if part).strip(),
                "email": user.email,
                "paid_order_count": paid_orders.count(),
                "total_spent": total_spent,
                "last_paid_order": paid_orders.order_by("-created_at").values_list("created_at", flat=True).first(),
            })

        orders = []
        if selected_user_id:
            try:
                selected_user_id = int(selected_user_id)
            except (TypeError, ValueError):
                return Response({"detail": "شناسه مشتری معتبر نیست."}, status=status.HTTP_400_BAD_REQUEST)
            user = User.objects.filter(pk=selected_user_id).first()
            if user is None:
                return Response({"detail": "مشتری پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
            user_orders = Order.objects.filter(user=user).select_related("postaladdress").prefetch_related("orderitem_set").order_by("-created_at")
            status_labels = dict(Order.Status.choices)
            orders = [{
                "id": order.id,
                "status": order.status,
                "status_label": status_labels.get(order.status, order.status),
                "is_paid": order.is_paid,
                "created_at": order.created_at,
                "pay_date": order.pay_date,
                "total": order.calculate_total_price(),
                "items_count": sum(item.quantity for item in order.orderitem_set.all()),
            } for order in user_orders]

        paid_order_count = Order.objects.filter(is_paid=True).count()
        paid_revenue = sum(
            order.calculate_total_price()
            for order in Order.objects.filter(is_paid=True).prefetch_related("orderitem_set")
        )
        return Response({
            "results": customers,
            "count": page.paginator.count,
            "page": page.number,
            "page_size": 25,
            "next": page.has_next(),
            "previous": page.has_previous(),
            "stats": {"paid_order_count": paid_order_count, "paid_revenue": paid_revenue, "customer_count": users.count()},
            "selected_user_id": selected_user_id,
            "orders": orders,
        })


class AdminOrderShippingView(APIView):
    """Admin queue and creation of independently trackable packages."""
    permission_classes = [IsAuthenticated]

    def _allowed(self, user):
        return bool(user.is_staff or user.is_superuser or getattr(user, "manage_users", False))

    def get(self, request):
        if not self._allowed(request.user):
            return Response({"detail": "شما اجازه مدیریت ارسال سفارش‌ها را ندارید."}, status=status.HTTP_403_FORBIDDEN)

        page_size = 10
        try:
            page_number = max(1, int(request.query_params.get("page", 1)))
        except (TypeError, ValueError):
            return Response({"detail": "شماره صفحه معتبر نیست."}, status=status.HTTP_400_BAD_REQUEST)

        category = request.query_params.get("filter", "pending")
        valid_categories = {"all", "pending", "transit", "not_delivered", "delivered", "cancelled", "unpaid"}
        if category not in valid_categories:
            return Response({"detail": "دسته‌بندی سفارش معتبر نیست."}, status=status.HTTP_400_BAD_REQUEST)

        base = Order.objects.select_related("user", "postaladdress").prefetch_related(
            "orderitem_set__product", "orderitem_set__variant",
            "shipments__items__order_item__product",
        ).order_by("-created_at", "-id")
        base = base.filter(Q(orderitem__isnull=False) | Q(shipments__isnull=False)).distinct()

        active_paid = base.filter(is_paid=True).exclude(
            status__in=[Order.Status.CANCELLED, Order.Status.EXPIRED, Order.Status.DELIVERED]
        )
        cancelled = base.filter(status__in=[Order.Status.CANCELLED, Order.Status.EXPIRED])
        delivered = base.filter(status=Order.Status.DELIVERED)
        transit = base.filter(shipments__status=Shipment.Status.SHIPPED).distinct()
        pending = active_paid.filter(status__in=[
            Order.Status.CONFIRMED, Order.Status.PROCESSING, Order.Status.PARTIALLY_SHIPPED,
        ])
        unpaid = base.filter(is_paid=False).exclude(
            status__in=[Order.Status.CANCELLED, Order.Status.EXPIRED]
        )
        counts = {
            "all": base.count(), "pending": pending.count(), "transit": transit.count(),
            "not_delivered": active_paid.count(), "delivered": delivered.count(),
            "cancelled": cancelled.count(), "unpaid": unpaid.count(),
        }
        querysets = {
            "all": base, "pending": pending, "transit": transit,
            "not_delivered": active_paid, "delivered": delivered,
            "cancelled": cancelled, "unpaid": unpaid,
        }
        paginator = Paginator(querysets[category], page_size)
        page_obj = paginator.get_page(page_number)

        results = []
        for order in page_obj.object_list:
            # Shipment rows are already prefetched; aggregate in Python to avoid
            # issuing multiple queries for every order item on the page.
            allocated_by_item = {}
            shipped_by_item = {}
            for shipment in order.shipments.all():
                for line in shipment.items.all():
                    allocated_by_item[line.order_item_id] = allocated_by_item.get(line.order_item_id, 0) + (
                        line.quantity if shipment.status != Shipment.Status.CANCELLED else 0
                    )
                    if shipment.status in (Shipment.Status.SHIPPED, Shipment.Status.DELIVERED):
                        shipped_by_item[line.order_item_id] = shipped_by_item.get(line.order_item_id, 0) + line.quantity

            items = []
            for item in order.orderitem_set.all():
                allocated = allocated_by_item.get(item.id, 0)
                shipped = shipped_by_item.get(item.id, 0)
                remaining = max(0, item.quantity - item.cancelled_quantity - allocated)
                if remaining or allocated or item.cancelled_quantity:
                    items.append({
                        "id": item.id, "name": item.product_name_snapshot or item.product.title,
                        "variant": item.variant_title_snapshot, "ordered": item.quantity,
                        "cancelled": item.cancelled_quantity, "allocated": allocated,
                        "shipped": shipped, "remaining": remaining,
                        "cancellation_reason": item.cancellation_reason,
                    })
            if not items and not order.shipments.all():
                continue
            try:
                address = order.postaladdress
                address_data = {
                    "province": address.province, "city": address.city,
                    "postal_code": address.postal_code, "exact_address": address.exact_address,
                    "phone": address.phone,
                }
            except PostalAddress.DoesNotExist:
                address_data = None
            results.append({
                "id": order.id, "status": order.status, "status_label": order.get_status_display(),
                "is_paid": order.is_paid, "created_at": order.created_at,
                "total": order.calculate_total_price(),
                "customer": {
                    "id": order.user_id,
                    "name": order.user.get_full_name() or order.user.get_username(),
                    "phone": address_data["phone"] if address_data else "",
                },
                "address": address_data, "items": items,
                "shipments": [{
                    "id": shipment.id, "status": shipment.status,
                    "status_label": shipment.get_status_display(),
                    "shipping_carrier": shipment.shipping_carrier,
                    "tracking_number": shipment.tracking_number,
                    "items": [{
                        "order_item_id": line.order_item_id,
                        "name": line.order_item.product_name_snapshot or line.order_item.product.title,
                        "quantity": line.quantity,
                    } for line in shipment.items.all()],
                } for shipment in order.shipments.all()],
            })
        return Response({
            "count": paginator.count, "page": page_obj.number, "page_size": page_size,
            "total_pages": paginator.num_pages, "next": page_obj.has_next(),
            "previous": page_obj.has_previous(), "filter": category,
            "counts": counts, "results": results,
        })

    @transaction.atomic
    def post(self, request, pk=None):
        if not self._allowed(request.user):
            return Response({"detail": "شما اجازه مدیریت ارسال سفارش‌ها را ندارید."}, status=status.HTTP_403_FORBIDDEN)
        try:
            order = Order.objects.select_for_update().get(pk=pk, is_paid=True)
        except Order.DoesNotExist:
            return Response({"detail": "سفارش پرداخت‌شده پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
        if order.status in (Order.Status.CANCELLED, Order.Status.EXPIRED):
            return Response({"detail": "برای سفارش لغوشده یا منقضی‌شده امکان ایجاد مرسوله وجود ندارد."}, status=status.HTTP_400_BAD_REQUEST)
        items_data = request.data.get("items", [])
        if not isinstance(items_data, list) or not items_data:
            return Response({"detail": "حداقل یک قلم برای مرسوله انتخاب کنید."}, status=status.HTTP_400_BAD_REQUEST)
        carrier = str(request.data.get("shipping_carrier", "")).strip()[:100]
        tracking = str(request.data.get("tracking_number", "")).strip()[:150]
        if not carrier and not tracking:
            return Response({"detail": "شرکت حمل‌ونقل یا کد رهگیری را وارد کنید."}, status=status.HTTP_400_BAD_REQUEST)
        parsed = []
        for row in items_data:
            try:
                item_id, quantity = int(row.get("order_item_id")), int(row.get("quantity"))
            except (TypeError, ValueError, AttributeError):
                return Response({"detail": "اقلام مرسوله معتبر نیستند."}, status=status.HTTP_400_BAD_REQUEST)
            if quantity < 1:
                return Response({"detail": "تعداد هر قلم باید حداقل یک باشد."}, status=status.HTTP_400_BAD_REQUEST)
            item = OrderItem.objects.select_for_update().filter(pk=item_id, order=order).first()
            if not item or quantity > item.remaining_quantity:
                return Response({"detail": "تعداد انتخاب‌شده از مقدار باقی‌مانده سفارش بیشتر است."}, status=status.HTTP_400_BAD_REQUEST)
            parsed.append((item, quantity))
        if len({item.pk for item, _ in parsed}) != len(parsed):
            return Response({"detail": "هر قلم را فقط یک بار در مرسوله انتخاب کنید."}, status=status.HTTP_400_BAD_REQUEST)
        shipment = Shipment.objects.create(order=order, shipping_carrier=carrier, tracking_number=tracking, status=Shipment.Status.SHIPPED, shipped_at=timezone.now())
        for item, quantity in parsed:
            ShipmentItem.objects.create(shipment=shipment, order_item=item, quantity=quantity)
        order.sync_shipping_status()
        return Response({"id": shipment.id, "status": shipment.status, "shipping_carrier": carrier, "tracking_number": tracking}, status=status.HTTP_201_CREATED)

    @transaction.atomic
    def patch(self, request, pk=None):
        if not self._allowed(request.user):
            return Response({"detail": "شما اجازه مدیریت ارسال سفارش‌ها را ندارید."}, status=status.HTTP_403_FORBIDDEN)
        shipment = Shipment.objects.select_for_update().filter(pk=pk).select_related("order").first()
        if not shipment:
            return Response({"detail": "مرسوله پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
        target = request.data.get("status")
        if target not in [Shipment.Status.SHIPPED, Shipment.Status.DELIVERED, Shipment.Status.CANCELLED]:
            return Response({"detail": "وضعیت مرسوله معتبر نیست."}, status=status.HTTP_400_BAD_REQUEST)
        if shipment.status == Shipment.Status.CANCELLED:
            return Response({"detail": "مرسوله لغوشده قابل تغییر نیست."}, status=status.HTTP_400_BAD_REQUEST)
        shipment.status = target
        if target == Shipment.Status.SHIPPED and not shipment.shipped_at:
            shipment.shipped_at = timezone.now()
        if target == Shipment.Status.DELIVERED:
            shipment.shipped_at = shipment.shipped_at or timezone.now()
            shipment.delivered_at = timezone.now()
        shipment.save(update_fields=["status", "shipped_at", "delivered_at"])
        shipment.order.sync_shipping_status()
        return Response({"id": shipment.id, "status": shipment.status, "shipped_at": shipment.shipped_at, "delivered_at": shipment.delivered_at})


class AdminOrderItemCancelView(APIView):
    permission_classes = [IsAuthenticated]

    @transaction.atomic
    def post(self, request, pk):
        user = request.user
        if not (user.is_staff or user.is_superuser or getattr(user, "manage_users", False)):
            return Response({"detail": "شما اجازه لغو اقلام سفارش را ندارید."}, status=status.HTTP_403_FORBIDDEN)
        item = OrderItem.objects.select_for_update().select_related("order").filter(pk=pk, order__is_paid=True).first()
        if not item:
            return Response({"detail": "قلم سفارش پیدا نشد."}, status=status.HTTP_404_NOT_FOUND)
        if item.order.status in (Order.Status.CANCELLED, Order.Status.EXPIRED):
            return Response({"detail": "سفارش لغوشده یا منقضی‌شده قابل تغییر نیست."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            quantity = int(request.data.get("quantity", item.remaining_quantity))
        except (TypeError, ValueError):
            return Response({"detail": "تعداد لغو معتبر نیست."}, status=status.HTTP_400_BAD_REQUEST)
        reason = str(request.data.get("reason", "")).strip()[:500]
        if quantity < 1 or quantity > item.remaining_quantity:
            return Response({"detail": "تعداد لغو از مقدار باقی‌مانده بیشتر است."}, status=status.HTTP_400_BAD_REQUEST)
        if not reason:
            return Response({"detail": "دلیل لغو را وارد کنید."}, status=status.HTTP_400_BAD_REQUEST)
        item.cancelled_quantity += quantity
        item.cancellation_reason = reason
        item.save(update_fields=["cancelled_quantity", "cancellation_reason"])
        item.order.sync_shipping_status()
        return Response({"id": item.id, "cancelled_quantity": item.cancelled_quantity, "remaining_quantity": item.remaining_quantity})
