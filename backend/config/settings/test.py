import os
from .base import *  # noqa: F403, F401

DEBUG = False

# Use PostgreSQL when TEST_DATABASE_URL is provided; otherwise SQLite in-memory for fast CI/local runs.
if os.environ.get('TEST_DATABASE_URL'):
    DATABASES = {
        'default': env.db('TEST_DATABASE_URL'),  # noqa: F405
    }
else:
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': ':memory:',
        }
    }

PASSWORD_HASHERS = [
    'django.contrib.auth.hashers.MD5PasswordHasher',
]

REST_FRAMEWORK['DEFAULT_THROTTLE_RATES'] = {  # noqa: F405
    'anon': '1000/minute',
    'user': '10000/minute',
    'auth': '1000/minute',
    'ai': '1000/minute',
}
