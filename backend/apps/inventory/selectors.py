from django.db.models import Case, IntegerField, Prefetch, Value, When
from .models import BranchStock, Product, ProductImage


def get_products_queryset(organization, *, include_sold_out: bool = True, branch_id=None, status_filter: str = ''):
    qs = (
        Product.objects.filter(organization=organization)
        .exclude(status=Product.Status.ARCHIVED)
        .prefetch_related(
            Prefetch('images', queryset=ProductImage.objects.filter(upload_status=ProductImage.UploadStatus.CONFIRMED)),
            Prefetch('branch_stocks', queryset=BranchStock.objects.select_related('branch')),
        )
    )

    if branch_id:
        qs = qs.filter(branch_stocks__branch_id=branch_id)

    if status_filter == 'available':
        qs = qs.filter(status=Product.Status.ACTIVE)
    elif status_filter == 'sold-out':
        qs = qs.filter(status=Product.Status.SOLD_OUT)
    elif status_filter == 'temporarily-unavailable':
        qs = qs.filter(status=Product.Status.TEMPORARILY_UNAVAILABLE)
    elif not include_sold_out:
        qs = qs.filter(status=Product.Status.ACTIVE)

    # Available products first
    qs = qs.annotate(
        availability_rank=Case(
            When(status=Product.Status.ACTIVE, then=Value(0)),
            default=Value(1),
            output_field=IntegerField(),
        )
    ).order_by('availability_rank', '-created_at')

    return qs.distinct()
