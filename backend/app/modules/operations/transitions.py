"""The request state machine. Every status change in the system goes through ``transition``."""

from __future__ import annotations

from app.core.exceptions import InvalidStateError
from app.core.time import utcnow
from app.modules.operations.models import OperationRequest, RequestStatus

S = RequestStatus

ALLOWED_TRANSITIONS: dict[RequestStatus, frozenset[RequestStatus]] = {
    S.DRAFT: frozenset({S.SUBMITTED, S.CANCELLED}),
    S.SUBMITTED: frozenset({S.PROCESSING, S.CANCELLED, S.FAILED}),
    S.PROCESSING: frozenset({S.VALIDATING, S.FAILED, S.CANCELLED}),
    S.VALIDATING: frozenset(
        {S.NEEDS_INFORMATION, S.PENDING_APPROVAL, S.APPROVED, S.FAILED, S.CANCELLED}
    ),
    S.NEEDS_INFORMATION: frozenset({S.SUBMITTED, S.CANCELLED}),
    S.PENDING_APPROVAL: frozenset(
        {S.NEEDS_INFORMATION, S.APPROVED, S.REJECTED, S.CANCELLED, S.FAILED}
    ),
    S.APPROVED: frozenset({S.COMPLETED, S.FAILED}),
    S.FAILED: frozenset({S.PROCESSING, S.VALIDATING, S.PENDING_APPROVAL, S.APPROVED, S.CANCELLED}),
    S.COMPLETED: frozenset(),
    S.REJECTED: frozenset(),
    S.CANCELLED: frozenset(),
}


def can_transition(current: RequestStatus, target: RequestStatus) -> bool:
    return target in ALLOWED_TRANSITIONS[current]


def assert_transition(current: RequestStatus, target: RequestStatus) -> None:
    if not can_transition(current, target):
        raise InvalidStateError(
            f"Cannot move a request from {current.value} to {target.value}",
            code="invalid_transition",
            details={"from": current.value, "to": target.value},
        )


def transition(request: OperationRequest, target: RequestStatus) -> RequestStatus:
    """Apply a validated transition and keep the lifecycle timestamps. Returns the old status."""
    previous = request.status
    assert_transition(previous, target)
    now = utcnow()
    request.status = target
    if target == S.SUBMITTED:
        request.submitted_at = now
        request.failure_reason = None
    elif target in (S.APPROVED, S.REJECTED):
        request.decided_at = now
    elif target == S.COMPLETED:
        request.completed_at = now
    elif target == S.CANCELLED:
        request.cancelled_at = now
    return previous
