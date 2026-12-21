from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("product_module", "0003_productvariant_title"),
    ]

    operations = [
        migrations.AlterField(
            model_name="product",
            name="description",
            field=models.TextField(blank=True, verbose_name="توضیحات محصول"),
        ),
    ]
