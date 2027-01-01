from django.db import migrations, models
import django.db.models.deletion


def migrate_legacy_shipments(apps, schema_editor):
    Order = apps.get_model("order_module", "Order")
    OrderItem = apps.get_model("order_module", "OrderItem")
    Shipment = apps.get_model("order_module", "Shipment")
    ShipmentItem = apps.get_model("order_module", "ShipmentItem")
    for order in Order.objects.all().iterator():
        if not order.shipping_carrier and not order.tracking_number and order.status not in ("shipped", "delivered"):
            continue
        shipment = Shipment.objects.create(
            order_id=order.pk,
            shipping_carrier=order.shipping_carrier,
            tracking_number=order.tracking_number,
            status="delivered" if order.status == "delivered" else "shipped",
            shipped_at=order.shipped_at,
            delivered_at=order.delivered_at,
        )
        for item in OrderItem.objects.filter(order_id=order.pk):
            ShipmentItem.objects.create(shipment=shipment, order_item_id=item.pk, quantity=item.quantity)


class Migration(migrations.Migration):
    dependencies = [("order_module", "0009_order_shipping_tracking")]
    operations = [
        migrations.AlterField(model_name="order", name="status", field=models.CharField(choices=[("pending", "در انتظار پرداخت"), ("confirmed", "تأیید شده"), ("processing", "در حال آماده‌سازی"), ("partially_shipped", "ارسال جزئی"), ("shipped", "ارسال شده"), ("delivered", "تحویل شده"), ("cancelled", "لغو شده"), ("expired", "منقضی شده")], default="pending", max_length=20, verbose_name="وضعیت سفارش")),
        migrations.AlterField(model_name="orderstatushistory", name="from_status", field=models.CharField(blank=True, choices=[("pending", "در انتظار پرداخت"), ("confirmed", "تأیید شده"), ("processing", "در حال آماده‌سازی"), ("partially_shipped", "ارسال جزئی"), ("shipped", "ارسال شده"), ("delivered", "تحویل شده"), ("cancelled", "لغو شده"), ("expired", "منقضی شده")], max_length=20, verbose_name="وضعیت قبلی")),
        migrations.AlterField(model_name="orderstatushistory", name="to_status", field=models.CharField(choices=[("pending", "در انتظار پرداخت"), ("confirmed", "تأیید شده"), ("processing", "در حال آماده‌سازی"), ("partially_shipped", "ارسال جزئی"), ("shipped", "ارسال شده"), ("delivered", "تحویل شده"), ("cancelled", "لغو شده"), ("expired", "منقضی شده")], max_length=20, verbose_name="وضعیت جدید")),
        migrations.AddField(model_name="orderitem", name="cancelled_quantity", field=models.PositiveIntegerField(default=0, verbose_name="تعداد لغوشده")),
        migrations.AddField(model_name="orderitem", name="cancellation_reason", field=models.CharField(blank=True, max_length=500, verbose_name="دلیل لغو")),
        migrations.CreateModel(name="Shipment", fields=[
            ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
            ("shipping_carrier", models.CharField(blank=True, max_length=100, verbose_name="شرکت حمل‌ونقل")),
            ("tracking_number", models.CharField(blank=True, db_index=True, max_length=150, verbose_name="کد رهگیری")),
            ("status", models.CharField(choices=[("preparing", "در حال آماده‌سازی"), ("shipped", "ارسال شده"), ("delivered", "تحویل شده"), ("cancelled", "لغو شده")], default="preparing", max_length=20, verbose_name="وضعیت مرسوله")),
            ("created_at", models.DateTimeField(auto_now_add=True)),
            ("shipped_at", models.DateTimeField(blank=True, null=True)),
            ("delivered_at", models.DateTimeField(blank=True, null=True)),
            ("order", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="shipments", to="order_module.order", verbose_name="سفارش")),
        ], options={"ordering": ["created_at", "id"], "verbose_name": "مرسوله", "verbose_name_plural": "مرسوله‌ها"}),
        migrations.CreateModel(name="ShipmentItem", fields=[
            ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
            ("quantity", models.PositiveIntegerField(default=1, verbose_name="تعداد")),
            ("order_item", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="shipment_items", to="order_module.orderitem", verbose_name="قلم سفارش")),
            ("shipment", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="items", to="order_module.shipment", verbose_name="مرسوله")),
        ], options={"verbose_name": "قلم مرسوله", "verbose_name_plural": "اقلام مرسوله"}),
        migrations.AddConstraint(model_name="shipmentitem", constraint=models.UniqueConstraint(fields=("shipment", "order_item"), name="unique_order_item_per_shipment")),
        migrations.RunPython(migrate_legacy_shipments, migrations.RunPython.noop),
        migrations.RemoveField(model_name="order", name="shipping_carrier"),
        migrations.RemoveField(model_name="order", name="tracking_number"),
        migrations.RemoveField(model_name="order", name="shipped_at"),
        migrations.RemoveField(model_name="order", name="delivered_at"),
    ]
