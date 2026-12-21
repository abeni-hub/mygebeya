from django.core.management.base import BaseCommand
from apps.orders.services import expire_overdue_reservations


class Command(BaseCommand):
    help = 'Expire overdue pending/approved reservations and release held stock.'

    def handle(self, *args, **options):
        count = expire_overdue_reservations()
        self.stdout.write(self.style.SUCCESS(f'Expired {count} overdue reservation(s).'))
