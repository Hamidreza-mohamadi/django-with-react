from django.db import migrations, models


def migrate_comment_status(apps, schema_editor):
    ProductComment = apps.get_model("product_module", "ProductComment")
    ProductComment.objects.filter(is_approved=True).update(status="approved")
    ProductComment.objects.filter(is_approved=False).update(status="pending")


class Migration(migrations.Migration):
    dependencies = [
        ("product_module", "0004_product_description_rich_text"),
    ]

    operations = [
        migrations.AddField(
            model_name="productcomment",
            name="status",
            field=models.CharField(choices=[("pending", "در انتظار تأیید"), ("approved", "تأییدشده"), ("rejected", "ردشده")], db_index=True, default="approved", max_length=12, verbose_name="وضعیت"),
        ),
        migrations.AddField(
            model_name="productcomment",
            name="is_deleted",
            field=models.BooleanField(db_index=True, default=False, verbose_name="دیدگاه حذف‌شده"),
        ),
        migrations.RunPython(migrate_comment_status, migrations.RunPython.noop),
        migrations.AlterModelOptions(
            name="productcomment",
            options={"ordering": ["create_date", "id"], "verbose_name": "کامنت", "verbose_name_plural": "کامنت ها"},
        ),
    ]
