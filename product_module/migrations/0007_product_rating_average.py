from django.db import migrations, models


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
    ]
