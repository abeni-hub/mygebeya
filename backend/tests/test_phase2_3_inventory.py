import pytest


@pytest.mark.django_db
def test_stock_operator_quick_create_and_same_brand_separate_listings(api_client, stock_operator, branches):
    api_client.force_authenticate(user=stock_operator)

    # First Fossil listing
    r1 = api_client.post('/api/v1/products/', {
        'name': 'Fossil',
        'brand': 'Fossil',
        'category': 'Watches',
        'wholesale_price': '4300.00',
        'points': 3,
        'branch_id': str(branches['main'].id),
        'initial_quantity': 3,
    }, format='json')
    assert r1.status_code == 201
    assert r1.data['quantity'] == 3
    assert r1.data['similar_products_warning'] == []

    # Second Fossil listing with model — must remain separate
    r2 = api_client.post('/api/v1/products/', {
        'name': 'Fossil Grant Chronograph',
        'brand': 'Fossil',
        'model': 'Grant Chronograph',
        'category': 'Watches',
        'wholesale_price': '4500.00',
        'points': 3,
        'branch_id': str(branches['main'].id),
        'initial_quantity': 2,
    }, format='json')
    assert r2.status_code == 201
    assert r2.data['id'] != r1.data['id']

    # Third Fossil with same brand+model triggers non-blocking duplicate warning
    r3 = api_client.post('/api/v1/products/', {
        'name': 'Fossil Grant Chronograph Black',
        'brand': 'Fossil',
        'model': 'Grant Chronograph',
        'category': 'Watches',
        'wholesale_price': '4600.00',
        'points': 3,
        'branch_id': str(branches['bole'].id),
        'initial_quantity': 1,
    }, format='json')
    assert r3.status_code == 201
    assert len(r3.data['similar_products_warning']) == 1


@pytest.mark.django_db
def test_r2_presigned_upload_and_confirm_and_reject_invalid_mime(api_client, stock_operator, branches):
    api_client.force_authenticate(user=stock_operator)
    prod = api_client.post('/api/v1/products/', {
        'name': 'Patek Philippe Nautilus',
        'brand': 'Patek Philippe',
        'category': 'Watches',
        'wholesale_price': '5300.00',
        'points': 5,
        'branch_id': str(branches['main'].id),
        'initial_quantity': 1,
    }, format='json').data

    # Invalid MIME type rejected
    bad = api_client.post('/api/v1/product-images/presign/', {
        'product': prod['id'],
        'mime_type': 'application/x-msdownload',
        'file_size_bytes': 1024,
        'angle': 'Front',
    }, format='json')
    assert bad.status_code == 400

    # Valid presign + confirm
    presign = api_client.post('/api/v1/product-images/presign/', {
        'product': prod['id'],
        'mime_type': 'image/webp',
        'file_size_bytes': 40000,
        'angle': 'Front',
        'is_primary': True,
    }, format='json')
    assert presign.status_code == 201
    assert 'upload_url' in presign.data

    confirm = api_client.post(f"/api/v1/product-images/{presign.data['id']}/confirm/", {
        'width': 1200,
        'height': 1200,
    }, format='json')
    assert confirm.status_code == 200
    assert confirm.data['upload_status'] == 'confirmed'


@pytest.mark.django_db
def test_restock_preserves_batches_and_branch_transfer_workflow(api_client, owner_user, stock_operator, branch_staff, branches):
    api_client.force_authenticate(user=stock_operator)
    prod = api_client.post('/api/v1/products/', {
        'name': 'Fossil Grant Chronograph',
        'brand': 'Fossil',
        'category': 'Watches',
        'wholesale_price': '4500.00',
        'points': 3,
        'branch_id': str(branches['main'].id),
        'initial_quantity': 2,
    }, format='json').data

    # Second arrival months later
    restock = api_client.post('/api/v1/stock-batches/receive/', {
        'product': prod['id'],
        'branch': str(branches['main'].id),
        'quantity': 4,
        'unit_price': '4600.00',
        'note': 'Second arrival',
    }, format='json')
    assert restock.status_code == 201

    batches = api_client.get(f"/api/v1/stock-batches/?product={prod['id']}")
    assert len(batches.data['results']) == 2

    # Transfer 3 from Main Shop to Bole Branch
    api_client.force_authenticate(user=owner_user)
    tr = api_client.post('/api/v1/stock-transfers/', {
        'product': prod['id'],
        'from_branch': str(branches['main'].id),
        'to_branch': str(branches['bole'].id),
        'quantity': 3,
        'note': 'Weekend stock',
    }, format='json')
    assert tr.status_code == 201
    tr_id = tr.data['id']

    # Dispatch from Main Shop
    disp = api_client.post(f'/api/v1/stock-transfers/{tr_id}/dispatch/')
    assert disp.status_code == 200
    assert disp.data['status'] == 'dispatched'

    # Bole branch staff receives 3
    api_client.force_authenticate(user=branch_staff)
    rec = api_client.post(f'/api/v1/stock-transfers/{tr_id}/receive/', {'received_quantity': 3}, format='json')
    assert rec.status_code == 200
    assert rec.data['status'] == 'received'

    detail = api_client.get(f"/api/v1/products/{prod['id']}/").data
    assert detail['quantity'] == 6
    by_branch = {b['branch_id']: b['available_quantity'] for b in detail['branch_stock']}
    assert by_branch[str(branches['main'].id)] == 3
    assert by_branch[str(branches['bole'].id)] == 3

    # Branch staff cannot adjust Main Shop stock (not assigned)
    unauth = api_client.post('/api/v1/stock-movements/adjust/', {
        'product': prod['id'],
        'branch': str(branches['main'].id),
        'delta': -1,
        'note': 'Unauthorized',
    }, format='json')
    assert unauth.status_code == 403
