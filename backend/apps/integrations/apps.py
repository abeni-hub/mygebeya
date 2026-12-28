from django.apps import AppConfig


class IntegrationsConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.integrations'

    def ready(self):
        from .scheduler import start_scheduled_post_worker

        start_scheduled_post_worker()
