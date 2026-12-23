from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [
        ("product_module", "0005_productcomment_moderation"),
        ("account_module", "0001_initial"),
    ]

    operations = [
        migrations.CreateModel(
            name="ProductCommentReport",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("reason", models.CharField(blank=True, max_length=1000, verbose_name="توضیحات گزارش")),
                ("status", models.CharField(choices=[("pending", "در انتظار بررسی"), ("reviewed", "بررسی‌شده"), ("dismissed", "رد گزارش")], db_index=True, default="pending", max_length=12, verbose_name="وضعیت گزارش")),
                ("created_at", models.DateTimeField(auto_now_add=True, verbose_name="زمان گزارش")),
                ("reviewed_at", models.DateTimeField(blank=True, null=True)),
                ("comment", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="reports", to="product_module.productcomment", verbose_name="دیدگاه")),
                ("reporter", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="product_comment_reports", to="account_module.user", verbose_name="گزارش‌دهنده")),
                ("reviewed_by", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="reviewed_product_comment_reports", to="account_module.user")),
            ],
            options={
                "verbose_name": "گزارش دیدگاه محصول",
                "verbose_name_plural": "گزارش‌های دیدگاه محصولات",
                "ordering": ["-created_at", "-id"],
            },
        ),
        migrations.AddConstraint(
            model_name="productcommentreport",
            constraint=models.UniqueConstraint(fields=("comment", "reporter"), name="unique_product_comment_reporter"),
        ),
    ]
