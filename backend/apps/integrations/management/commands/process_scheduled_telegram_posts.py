import time
from django.core.management.base import BaseCommand
from apps.integrations.posting import process_due_scheduled_posts


class Command(BaseCommand):
    help = 'Dispatch pending scheduled Telegram product posts whose scheduled_for time has arrived.'

    def add_arguments(self, parser):
        parser.add_argument('--loop', action='store_true', help='Keep polling for due scheduled posts.')
        parser.add_argument('--interval', type=int, default=30, help='Polling interval in seconds when --loop is set.')
        parser.add_argument('--limit', type=int, default=25, help='Maximum posts to process per cycle.')

    def handle(self, *args, **options):
        loop = options['loop']
        interval = max(5, int(options['interval']))
        limit = max(1, int(options['limit']))

        while True:
            processed = process_due_scheduled_posts(limit=limit)
            sent_count = sum(1 for p in processed if p.status == 'sent')
            failed_count = sum(1 for p in processed if p.status == 'failed')
            if processed:
                self.stdout.write(
                    self.style.SUCCESS(
                        f'Processed {len(processed)} due Telegram post(s): {sent_count} sent, {failed_count} failed.'
                    )
                )
            elif not loop:
                self.stdout.write('No due scheduled Telegram posts.')
            if not loop:
                break
            time.sleep(interval)
