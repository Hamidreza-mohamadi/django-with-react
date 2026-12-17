from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("product_module", "0001_initial"),
    ]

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
    ]
