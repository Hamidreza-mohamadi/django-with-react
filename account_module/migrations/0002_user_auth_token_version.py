from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("account_module", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="user",
            name="auth_token_version",
            field=models.PositiveIntegerField(default=0, verbose_name="نسخه اعتبار نشست‌ها"),
        ),
    ]
