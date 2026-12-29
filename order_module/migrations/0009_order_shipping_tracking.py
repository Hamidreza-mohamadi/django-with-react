from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("order_module", "0008_order_expired_status"),
    ]

    operations = [
        migrations.AddField(
            model_name="order",
            name="shipping_carrier",
            field=models.CharField(blank=True, max_length=100, verbose_name="شرکت حمل‌ونقل"),
        ),
        migrations.AddField(
            model_name="order",
            name="tracking_number",
            field=models.CharField(blank=True, db_index=True, max_length=150, verbose_name="کد رهگیری مرسوله"),
        ),
        migrations.AddField(
            model_name="order",
            name="shipped_at",
            field=models.DateTimeField(blank=True, null=True, verbose_name="تاریخ ارسال"),
        ),
        migrations.AddField(
            model_name="order",
            name="delivered_at",
            field=models.DateTimeField(blank=True, null=True, verbose_name="تاریخ تحویل"),
        ),
    ]
