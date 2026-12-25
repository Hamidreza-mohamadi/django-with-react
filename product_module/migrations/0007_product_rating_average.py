from django.db import migrations, models


def backfill_product_ratings(apps, schema_editor):
    Product = apps.get_model("product_module", "Product")
    ProductComment = apps.get_model("product_module", "ProductComment")
    from django.db.models import Avg

    for product in Product.objects.all().iterator():
        average = ProductComment.objects.filter(
            product_id=product.pk,
            parent__isnull=True,
            status="approved",
            is_deleted=False,
            rate__gte=1,
            rate__lte=5,
        ).aggregate(value=Avg("rate"))["value"]
        if average is not None:
            Product.objects.filter(pk=product.pk).update(rating=average)


class Migration(migrations.Migration):
    dependencies = [
        ("product_module", "0006_productcomment_reports"),
    ]

    operations = [
        migrations.AlterField(
            model_name="product",
            name="rating",
            field=models.DecimalField(
                blank=True,
                decimal_places=2,
                max_digits=3,
                null=True,
                verbose_name="امتیاز محصول",
            ),
        ),
        migrations.RunPython(backfill_product_ratings, migrations.RunPython.noop),
    ]
