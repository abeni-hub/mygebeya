import os
import sys
from pathlib import Path

from django.core.wsgi import get_wsgi_application

root = Path(__file__).resolve().parent.parent
apps_dir = str(root / 'apps')
if apps_dir not in sys.path:
    sys.path.insert(0, apps_dir)

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings.production')
application = get_wsgi_application()
