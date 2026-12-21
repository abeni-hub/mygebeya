from django.urls import path
from .views import CurrentOrganizationView, OrganizationSettingsView

urlpatterns = [
    path('current/', CurrentOrganizationView.as_view(), name='organization-current'),
    path('settings/', OrganizationSettingsView.as_view(), name='organization-settings'),
]
