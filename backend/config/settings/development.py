from .base import *  # noqa: F403, F401

DEBUG = True

if env('USE_SQLITE_FOR_DEV', default=True):  # noqa: F405
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': BASE_DIR / 'db.sqlite3',  # noqa: F405
        }
    }
else:
    DATABASES = {
        'default': env.db('DATABASE_URL', default='postgres://postgres:postgres@localhost:5432/wholesale_db')  # noqa: F405
    }
