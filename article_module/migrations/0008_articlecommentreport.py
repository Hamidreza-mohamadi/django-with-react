# Generated manually for article comment reporting.
from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [
        ("article_module", "0007_articlecomment_is_deleted"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="ArticleCommentReport",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("reason", models.CharField(blank=True, max_length=1000, verbose_name="توضیحات گزارش")),
                ("status", models.CharField(choices=[("pending", "در انتظار بررسی"), ("reviewed", "بررسی‌شده"), ("dismissed", "رد گزارش")], db_index=True, default="pending", max_length=12, verbose_name="وضعیت گزارش")),
                ("created_at", models.DateTimeField(auto_now_add=True, verbose_name="زمان گزارش")),
                ("reviewed_at", models.DateTimeField(blank=True, null=True)),
                ("comment", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="reports", to="article_module.articlecomment", verbose_name="دیدگاه")),
                ("reporter", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="article_comment_reports", to=settings.AUTH_USER_MODEL, verbose_name="گزارش‌دهنده")),
                ("reviewed_by", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="reviewed_article_comment_reports", to=settings.AUTH_USER_MODEL)),
            ],
            options={"verbose_name": "گزارش دیدگاه", "verbose_name_plural": "گزارش‌های دیدگاه", "ordering": ["-created_at", "-id"]},
        ),
        migrations.AddConstraint(model_name="articlecommentreport", constraint=models.UniqueConstraint(fields=("comment", "reporter"), name="unique_article_comment_reporter")),
    ]
