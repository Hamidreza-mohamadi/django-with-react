from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("article_module", "0006_article_cms_permissions"),
    ]

    operations = [
        migrations.AddField(
            model_name="articlecomment",
            name="is_deleted",
            field=models.BooleanField(db_index=True, default=False, verbose_name="دیدگاه حذف‌شده"),
        ),
    ]
