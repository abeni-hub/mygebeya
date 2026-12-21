from .models import AuditLog


def log_audit(
    *,
    organization,
    user=None,
    branch=None,
    action: str,
    entity_type: str,
    entity_id: str,
    before_data: dict | None = None,
    after_data: dict | None = None,
    reason: str = '',
) -> AuditLog:
    return AuditLog.objects.create(
        organization=organization,
        branch=branch,
        user=user,
        role=getattr(user, 'role', '') if user else '',
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id),
        before_data=before_data or {},
        after_data=after_data or {},
        reason=reason,
    )
