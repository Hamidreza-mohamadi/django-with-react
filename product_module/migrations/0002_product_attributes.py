from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("product_module", "0001_initial"),
    ]

    def copy_category_attributes_to_products(apps, schema_editor):
        Product = apps.get_model("product_module", "Product")
        for product in Product.objects.all().iterator():
            attribute_ids = set()
            for category in product.category.all():
                attribute_ids.update(category.attributes.values_list("id", flat=True))
            product.attributes.set(attribute_ids)

    operations = [
        migrations.AddField(
            model_name="product",
            name="attributes",
            field=models.ManyToManyField(
                blank=True,
                related_name="products",
                to="product_module.attribute",
                verbose_name="ویژگی‌های انتخاب‌شده محصول",
            ),
        ),
        migrations.RunPython(copy_category_attributes_to_products, migrations.RunPython.noop),
    ]
