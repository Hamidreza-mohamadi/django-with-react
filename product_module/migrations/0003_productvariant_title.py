from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("product_module", "0002_product_attributes"),
    ]

    operations = [
        migrations.AddField(
            model_name="productvariant",
            name="title",
            field=models.CharField(blank=True, default="", max_length=100, verbose_name="عنوان تنوع"),
        ),
    ]
