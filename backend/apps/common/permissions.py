from rest_framework.permissions import BasePermission


class _OrgRolePermission(BasePermission):
    """Base permission requiring an active authenticated user with an organization and matching role."""

    allowed_roles: tuple[str, ...] | None = None

    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated and user.is_active):
            return False
        if user.organization_id is None:
            self.message = 'No organization is assigned to this account.'
            return False
        if self.allowed_roles is not None and user.role not in self.allowed_roles:
            return False
        return True


class HasOrganization(_OrgRolePermission):
    """Requires the authenticated user to belong to an organization."""

    allowed_roles = None


class IsOwner(_OrgRolePermission):
    """Allows access only to organization owners."""

    allowed_roles = ('owner',)


class IsStockOperatorOrOwner(_OrgRolePermission):
    """Allows access to owners and stock operators."""

    allowed_roles = ('owner', 'stock-operator')


class IsBranchStaffOrAbove(_OrgRolePermission):
    """Allows access to owners, stock operators, and branch staff."""

    allowed_roles = ('owner', 'stock-operator', 'branch-staff')


class IsReseller(_OrgRolePermission):
    """Allows access to active resellers."""

    allowed_roles = ('reseller',)


class IsSameOrganization(BasePermission):
    """Object-level guard ensuring the object belongs to the user's organization."""

    def has_object_permission(self, request, view, obj):
        org = getattr(obj, 'organization', None)
        if org is None and hasattr(obj, 'product'):
            org = obj.product.organization
        if org is None:
            return True
        return org == request.user.organization
