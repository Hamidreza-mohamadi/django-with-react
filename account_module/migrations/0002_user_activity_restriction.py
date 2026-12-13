from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("account_module", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="user",
            name="is_blocked",
            field=models.BooleanField(default=False, verbose_name="مسدودیت فعالیت"),
        ),
        migrations.AddField(
            model_name="user",
            name="blocked_until",
            field=models.DateTimeField(blank=True, null=True, verbose_name="پایان مسدودیت"),
        ),
        migrations.AddField(
            model_name="user",
            name="block_reason",
            field=models.CharField(blank=True, default="", max_length=500, verbose_name="دلیل مسدودیت"),
        ),
    ]
