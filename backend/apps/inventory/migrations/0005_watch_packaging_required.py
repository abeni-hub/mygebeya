from django.db import migrations


def require_watch_packaging(apps, schema_editor):
    ProductOptionGroup = apps.get_model('inventory', 'ProductOptionGroup')
    ProductOptionGroup.objects.filter(name='Watch Packaging', is_required=False).update(is_required=True)


class Migration(migrations.Migration):

    dependencies = [
        ('inventory', '0004_productoptionchoice_allow_custom_price_and_more'),
    ]

    operations = [
        migrations.RunPython(require_watch_packaging, migrations.RunPython.noop),
    ]
