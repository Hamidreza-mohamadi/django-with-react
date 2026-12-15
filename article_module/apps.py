from django.apps import AppConfig


class MyAppConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'article_module'

    def ready(self):
        from . import signals  # noqa: F401
