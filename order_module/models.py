from django.db import models
from account_module.models import User
from product_module.models import Product, ProductVariant


# Create your models here.


class Order(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "در انتظار پرداخت"
        CONFIRMED = "confirmed", "تأیید شده"
        PROCESSING = "processing", "در حال آماده‌سازی"
        PARTIALLY_SHIPPED = "partially_shipped", "ارسال جزئی"
        SHIPPED = "shipped", "ارسال شده"
        DELIVERED = "delivered", "تحویل شده"
        CANCELLED = "cancelled", "لغو شده"
        EXPIRED = "expired", "منقضی شده"

    user = models.ForeignKey(User, on_delete=models.PROTECT, verbose_name="کاربر")
    pay_date = models.DateField(verbose_name="تاریخ پرداخت", null=True, blank=True)
    is_paid = models.BooleanField(verbose_name="پرداخت شده", default=False)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING, verbose_name="وضعیت سفارش")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="تاریخ ثبت")
    updated_at = models.DateTimeField(auto_now=True, verbose_name="آخرین تغییر")
    expires_at = models.DateTimeField(null=True, blank=True, verbose_name="مهلت پرداخت")
    shipping_carrier = models.CharField(max_length=100, blank=True, verbose_name="شرکت حمل‌ونقل")
    tracking_number = models.CharField(max_length=150, blank=True, db_index=True, verbose_name="کد رهگیری مرسوله")
    shipped_at = models.DateTimeField(null=True, blank=True, verbose_name="تاریخ ارسال")
    delivered_at = models.DateTimeField(null=True, blank=True, verbose_name="تاریخ تحویل")

    def sync_shipping_status(self):
        if not self.is_paid or self.status in (self.Status.CANCELLED, self.Status.EXPIRED):
            return
        items = list(self.orderitem_set.all())
        if not items:
            return
        all_cancelled = all(item.cancelled_quantity >= item.quantity for item in items)
        shipped = sum(item.shipped_quantity for item in items)
        total = sum(item.quantity - item.cancelled_quantity for item in items)
        if all_cancelled:
            return
        if shipped and shipped >= total:
            new_status = self.Status.DELIVERED if not self.shipments.exclude(status__in=[Shipment.Status.DELIVERED, Shipment.Status.CANCELLED]).exists() and self.shipments.filter(status=Shipment.Status.DELIVERED).exists() else self.Status.SHIPPED
        elif shipped:
            new_status = self.Status.PARTIALLY_SHIPPED
        else:
            new_status = self.Status.CONFIRMED
        if self.status != new_status:
            previous = self.status
            self.status = new_status
            self.save(update_fields=["status", "updated_at"])
            OrderStatusHistory.objects.create(order=self, from_status=previous, to_status=new_status, note="وضعیت ارسال سفارش به‌روزرسانی شد.")

    def total_net_price(self):
        total_amount = 0
        for item in self.orderitem_set.all():
            total_amount += item.item_total_price()
        return total_amount

    def calculate_total_price(self):
        total_amount = 0
        try:
            address = self.postaladdress
        except PostalAddress.DoesNotExist:
            address = None
        if address and address.shipping_cost:
            total_amount += address.shipping_cost
        for item in self.orderitem_set.all():
            total_amount += item.item_total_price()
        return total_amount

    def __str__(self):
        return str(self.user)

    class Meta:
        verbose_name = "سفارش"
        verbose_name_plural = "سفارش‌ها"


class OrderItem(models.Model):
    order = models.ForeignKey(Order, on_delete=models.CASCADE, verbose_name="سبد خرید")
    product = models.ForeignKey(Product, on_delete=models.PROTECT, verbose_name="محصول")
    variant = models.ForeignKey(ProductVariant, on_delete=models.PROTECT, null=True, blank=True, related_name="order_items", verbose_name="تنوع خریداری‌شده")
    quantity = models.PositiveIntegerField(verbose_name="تعداد", default=1)
    unit_price = models.PositiveIntegerField(verbose_name="قیمت واحد هنگام سفارش", null=True, blank=True)
    final_price = models.IntegerField(verbose_name="مبلغ کل ردیف سفارش", null=True, blank=True)
    final_discount = models.IntegerField(verbose_name="مبلغ تخفیف نهایی", default=0)
    product_name_snapshot = models.CharField(max_length=255, blank=True, verbose_name="نام محصول هنگام خرید")
    sku_snapshot = models.CharField(max_length=64, blank=True, verbose_name="شناسه کالا هنگام خرید")
    variant_title_snapshot = models.CharField(max_length=100, blank=True, verbose_name="عنوان تنوع هنگام خرید")
    variant_attributes_snapshot = models.JSONField(default=list, blank=True, verbose_name="ویژگی‌های واریانت هنگام خرید")

    cancelled_quantity = models.PositiveIntegerField(default=0, verbose_name="تعداد لغوشده")
    cancellation_reason = models.CharField(max_length=500, blank=True, verbose_name="دلیل لغو")

    @property
    def allocated_quantity(self):
        return sum(line.quantity for line in self.shipment_items.exclude(shipment__status=Shipment.Status.CANCELLED))

    @property
    def shipped_quantity(self):
        return sum(line.quantity for line in self.shipment_items.filter(shipment__status__in=[Shipment.Status.SHIPPED, Shipment.Status.DELIVERED]))

    @property
    def remaining_quantity(self):
        return max(0, self.quantity - self.cancelled_quantity - self.allocated_quantity)

    def allowance_applied(self):
        allowance_amount = 0
        if self.allowance_set.exists():
            for discount in self.allowance_set.all():
                allowance_amount += discount.amount
        return allowance_amount

    def item_total_price(self):
        if self.final_price is not None:
            return max(0, self.final_price)
        else:
            # Legacy order rows should have been linked to a variant by migration.
            unit_price = self.variant.price if self.variant_id else 0
            return max(0, unit_price * self.quantity - self.allowance_applied())

    def __str__(self):
        return str(self.product)

    class Meta:
        verbose_name = "خرید محصول"
        verbose_name_plural = "خریدهای محصول"


class PostalAddress(models.Model):
    province = models.CharField(max_length=200, verbose_name="استان", blank=True)
    city = models.CharField(max_length=200, verbose_name="شهر")
    postal_code = models.CharField(max_length=20, verbose_name="کد پستی")
    exact_address = models.CharField(max_length=200, verbose_name="آدرس دقیق")
    phone = models.CharField(max_length=20, verbose_name="شماره تماس")
    order = models.OneToOneField(Order, on_delete=models.SET_NULL, verbose_name="سبد خرید", null=True, blank=True)
    shipping_cost = models.IntegerField(verbose_name="هزینه ارسال", blank=True, null=True, default=40000)

    class Meta:
        verbose_name = "آدرس پستی"
        verbose_name_plural = "آدرس های پستی"


class Allowance(models.Model):
    title = models.CharField(max_length=200, verbose_name="بن خرید", blank=True,null=True)
    code = models.CharField(max_length=20, unique=True, verbose_name="کد بن خرید")
    amount = models.IntegerField(verbose_name="مبلغ", default=0)
    valid_from = models.DateTimeField(verbose_name="اعتبار از")
    valid_until = models.DateTimeField(verbose_name="اعتبار تا")
    is_active = models.BooleanField(default=True, verbose_name="فعال")
    order_item = models.ManyToManyField(OrderItem, verbose_name="خرید محصول", null=True, blank=True)
    product = models.ManyToManyField(Product, verbose_name="فقط این محصولات", null=True, blank=True)

    def __str__(self):
        if self.title:
            return self.title
        else:
            return self.code

    class Meta:
        verbose_name = "بن خرید"
        verbose_name_plural = "بن های خرید"

class OrderStatusHistory(models.Model):
    """Append-only record of order status transitions."""

    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="status_history", verbose_name="سفارش")
    from_status = models.CharField(max_length=20, choices=Order.Status.choices, blank=True, verbose_name="وضعیت قبلی")
    to_status = models.CharField(max_length=20, choices=Order.Status.choices, verbose_name="وضعیت جدید")
    changed_by = models.ForeignKey(
        User, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="order_status_changes", verbose_name="تغییردهنده",
    )
    note = models.CharField(max_length=500, blank=True, verbose_name="توضیحات")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="زمان تغییر")

    class Meta:
        ordering = ["created_at", "id"]
        verbose_name = "تاریخچه وضعیت سفارش"
        verbose_name_plural = "تاریخچه وضعیت سفارش‌ها"

    def __str__(self):
        return f"Order #{self.order_id}: {self.from_status or '—'} → {self.to_status}"


class PaymentEvent(models.Model):
    """Provider-neutral payment attempt/result log; does not process real payments."""

    class Status(models.TextChoices):
        INITIATED = "initiated", "آغاز شده"
        SUCCEEDED = "succeeded", "موفق"
        FAILED = "failed", "ناموفق"
        REFUNDED = "refunded", "بازپرداخت شده"

    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="payment_events", verbose_name="سفارش")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.INITIATED, verbose_name="وضعیت پرداخت")
    provider = models.CharField(max_length=80, blank=True, verbose_name="درگاه پرداخت")
    reference = models.CharField(max_length=150, blank=True, db_index=True, verbose_name="شناسه مرجع")
    amount = models.PositiveBigIntegerField(verbose_name="مبلغ")
    currency = models.CharField(max_length=12, default="TOMAN", verbose_name="واحد پول")
    raw_response = models.JSONField(default=dict, blank=True, verbose_name="پاسخ خام درگاه")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="زمان ثبت")

    class Meta:
        ordering = ["-created_at", "-id"]
        verbose_name = "رویداد پرداخت"
        verbose_name_plural = "رویدادهای پرداخت"

    def __str__(self):
        return f"Order #{self.order_id} - {self.get_status_display()}"


class Shipment(models.Model):
    class Status(models.TextChoices):
        PREPARING = "preparing", "در حال آماده‌سازی"
        SHIPPED = "shipped", "ارسال شده"
        DELIVERED = "delivered", "تحویل شده"
        CANCELLED = "cancelled", "لغو شده"

    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="shipments", verbose_name="سفارش")
    shipping_carrier = models.CharField(max_length=100, blank=True, verbose_name="شرکت حمل‌ونقل")
    tracking_number = models.CharField(max_length=150, blank=True, db_index=True, verbose_name="کد رهگیری")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PREPARING, verbose_name="وضعیت مرسوله")
    created_at = models.DateTimeField(auto_now_add=True)
    shipped_at = models.DateTimeField(null=True, blank=True)
    delivered_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["created_at", "id"]
        verbose_name = "مرسوله"
        verbose_name_plural = "مرسوله‌ها"

    def __str__(self):
        return f"مرسوله #{self.pk} سفارش #{self.order_id}"


class ShipmentItem(models.Model):
    shipment = models.ForeignKey(Shipment, on_delete=models.CASCADE, related_name="items", verbose_name="مرسوله")
    order_item = models.ForeignKey(OrderItem, on_delete=models.PROTECT, related_name="shipment_items", verbose_name="قلم سفارش")
    quantity = models.PositiveIntegerField(verbose_name="تعداد", default=1)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["shipment", "order_item"], name="unique_order_item_per_shipment")]
        verbose_name = "قلم مرسوله"
        verbose_name_plural = "اقلام مرسوله"

    def __str__(self):
        return f"{self.order_item} × {self.quantity}"
