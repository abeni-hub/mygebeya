from rest_framework import status
from rest_framework.exceptions import APIException
from rest_framework.views import exception_handler


class DomainError(APIException):
    status_code = status.HTTP_400_BAD_REQUEST
    default_detail = 'A business rule validation error occurred.'
    default_code = 'domain_error'


class InsufficientStockError(DomainError):
    status_code = status.HTTP_409_CONFLICT
    default_detail = 'Insufficient available stock for this operation.'
    default_code = 'insufficient_stock'


class ConflictError(DomainError):
    status_code = status.HTTP_409_CONFLICT
    default_detail = 'Resource state conflict.'
    default_code = 'conflict'


def custom_exception_handler(exc, context):
    response = exception_handler(exc, context)
    if response is not None:
        code = getattr(exc, 'default_code', 'error')
        if isinstance(response.data, dict) and 'detail' in response.data:
            detail = response.data['detail']
            if isinstance(detail, list) and detail:
                detail = str(detail[0])
            response.data = {
                'detail': detail,
                'code': code,
            }
        elif isinstance(response.data, dict):
            response.data = {
                'detail': 'Validation failed.',
                'code': code,
                'errors': response.data,
            }
        elif isinstance(response.data, list):
            response.data = {
                'detail': response.data[0] if response.data else 'Request failed.',
                'code': code,
                'errors': response.data,
            }
    return response
