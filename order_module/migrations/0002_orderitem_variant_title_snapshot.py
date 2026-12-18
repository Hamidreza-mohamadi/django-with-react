from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("order_module", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="orderitem",
            name="variant_title_snapshot",
            field=models.CharField(blank=True, max_length=100, verbose_name="عنوان تنوع هنگام خرید"),
        ),
    ]
