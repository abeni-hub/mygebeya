from django.contrib import admin
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

from apps.accounts.urls import auth_urlpatterns, users_urlpatterns
from apps.integrations.urls import telegram_auth_urlpatterns

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/schema/', SpectacularAPIView.as_view(), name='schema'),
    path('api/docs/', SpectacularSwaggerView.as_view(url_name='schema'), name='swagger-ui'),
    path('api/v1/auth/', include(auth_urlpatterns)),
    path('api/v1/auth/', include(telegram_auth_urlpatterns)),
    path('api/v1/', include(users_urlpatterns)),
    path('api/v1/organizations/', include('apps.organizations.urls')),
    path('api/v1/', include('apps.branches.urls')),
    path('api/v1/', include('apps.inventory.urls')),
    path('api/v1/', include('apps.orders.urls')),
    path('api/v1/', include('apps.delivery.urls')),
    path('api/v1/', include('apps.sales.urls')),
    path('api/v1/', include('apps.promotions.urls')),
    path('api/v1/', include('apps.rewards.urls')),
    path('api/v1/', include('apps.settlements.urls')),
    path('api/v1/', include('apps.audit.urls')),
    path('api/v1/', include('apps.notifications.urls')),
    path('api/v1/', include('apps.integrations.urls')),
]
