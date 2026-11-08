from __future__ import annotations

import pytest

from app.core.exceptions import InvalidStateError
from app.modules.operations.models import OperationRequest, RequestStatus, RequestType
from app.modules.operations.transitions import ALLOWED_TRANSITIONS, can_transition, transition

S = RequestStatus


def _request(status: RequestStatus) -> OperationRequest:
    return OperationRequest(
        request_number=1,
        reference="PR-0001",
        request_type=RequestType.PURCHASE,
        status=status,
        title="x",
        description="",
        data={},
    )


def test_every_status_has_a_transition_entry() -> None:
    assert set(ALLOWED_TRANSITIONS) == set(RequestStatus)


def test_terminal_statuses_have_no_exits() -> None:
    for terminal in (S.COMPLETED, S.REJECTED, S.CANCELLED):
        assert ALLOWED_TRANSITIONS[terminal] == frozenset()


@pytest.mark.parametrize(
    ("current", "target"),
    [
        (S.DRAFT, S.SUBMITTED),
        (S.SUBMITTED, S.PROCESSING),
        (S.PROCESSING, S.VALIDATING),
        (S.VALIDATING, S.NEEDS_INFORMATION),
        (S.VALIDATING, S.PENDING_APPROVAL),
        (S.NEEDS_INFORMATION, S.SUBMITTED),
        (S.PENDING_APPROVAL, S.APPROVED),
        (S.PENDING_APPROVAL, S.REJECTED),
        (S.PENDING_APPROVAL, S.NEEDS_INFORMATION),
        (S.APPROVED, S.COMPLETED),
        (S.FAILED, S.PROCESSING),
    ],
)
def test_happy_path_transitions_are_allowed(current: RequestStatus, target: RequestStatus) -> None:
    assert can_transition(current, target)


@pytest.mark.parametrize(
    ("current", "target"),
    [
        (S.DRAFT, S.APPROVED),
        (S.DRAFT, S.COMPLETED),
        (S.SUBMITTED, S.APPROVED),
        (S.COMPLETED, S.DRAFT),
        (S.REJECTED, S.APPROVED),
        (S.CANCELLED, S.SUBMITTED),
        (S.APPROVED, S.REJECTED),
    ],
)
def test_shortcuts_and_resurrections_are_rejected(
    current: RequestStatus, target: RequestStatus
) -> None:
    assert not can_transition(current, target)
    with pytest.raises(InvalidStateError) as exc_info:
        transition(_request(current), target)
    assert exc_info.value.code == "invalid_transition"


def test_transition_maintains_timestamps() -> None:
    request = _request(S.DRAFT)
    assert transition(request, S.SUBMITTED) == S.DRAFT
    assert request.submitted_at is not None
    transition(request, S.PROCESSING)
    transition(request, S.VALIDATING)
    transition(request, S.PENDING_APPROVAL)
    transition(request, S.APPROVED)
    assert request.decided_at is not None
    transition(request, S.COMPLETED)
    assert request.completed_at is not None
    assert request.status == S.COMPLETED
