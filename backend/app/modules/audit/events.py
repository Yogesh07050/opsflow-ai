"""Audit event vocabulary. Add new events here so they are discoverable and tested."""

from __future__ import annotations

from enum import StrEnum


class AuditEvent(StrEnum):
    # Accounts & sessions
    USER_REGISTERED = "user.registered"
    USER_LOGGED_IN = "user.logged_in"
    USER_LOGIN_FAILED = "user.login_failed"
    USER_LOGGED_OUT = "user.logged_out"
    USER_TOKEN_REUSE_DETECTED = "user.token_reuse_detected"
    USER_SWITCHED_ORGANIZATION = "user.switched_organization"

    # Organisation & membership
    ORGANIZATION_CREATED = "organization.created"
    ORGANIZATION_UPDATED = "organization.updated"
    MEMBER_INVITED = "organization.member_invited"
    INVITATION_ACCEPTED = "organization.invitation_accepted"
    INVITATION_REVOKED = "organization.invitation_revoked"
    MEMBER_ROLE_CHANGED = "organization.member_role_changed"
    MEMBER_REMOVED = "organization.member_removed"

    POLICIES_UPDATED = "organization.policies_updated"

    # Requests
    REQUEST_CREATED = "request.created"
    REQUEST_UPDATED = "request.updated"
    REQUEST_SUBMITTED = "request.submitted"
    REQUEST_RESUBMITTED = "request.resubmitted"
    REQUEST_CANCELLED = "request.cancelled"
    REQUEST_STATUS_CHANGED = "request.status_changed"
    REQUEST_VALIDATION_PASSED = "request.validation_passed"
    REQUEST_VALIDATION_FAILED = "request.validation_failed"
    REQUEST_INFORMATION_REQUESTED = "request.information_requested"
    REQUEST_COMPLETED = "request.completed"
    REQUEST_FAILED = "request.failed"

    # Documents & AI
    DOCUMENT_UPLOADED = "document.uploaded"
    DOCUMENT_DELETED = "document.deleted"
    DOCUMENT_PROCESSING_STARTED = "document.processing_started"
    DOCUMENT_PROCESSED = "document.processed"
    DOCUMENT_PROCESSING_FAILED = "document.processing_failed"
    AI_PROCESSING_STARTED = "ai.processing_started"
    AI_EXTRACTION_COMPLETED = "ai.extraction_completed"
    AI_PROCESSING_FAILED = "ai.processing_failed"
    AI_PING_EXECUTED = "ai.ping_executed"

    # Workflows
    WORKFLOW_STARTED = "workflow.started"
    WORKFLOW_STEP_COMPLETED = "workflow.step_completed"
    WORKFLOW_STEP_FAILED = "workflow.step_failed"
    WORKFLOW_WAITING = "workflow.waiting"
    WORKFLOW_COMPLETED = "workflow.completed"
    WORKFLOW_FAILED = "workflow.failed"
    WORKFLOW_RETRIED = "workflow.retried"
    WORKFLOW_CANCELLED = "workflow.cancelled"
    WORKFLOW_DEFINITION_UPDATED = "workflow.definition_updated"

    # Approvals
    APPROVAL_REQUESTED = "approval.requested"
    APPROVAL_GRANTED = "approval.granted"
    APPROVAL_REJECTED = "approval.rejected"
    APPROVAL_INFORMATION_REQUESTED = "approval.information_requested"
    APPROVAL_COMMENTED = "approval.commented"
    APPROVAL_CANCELLED = "approval.cancelled"

    # Registers
    PURCHASE_RECORD_CREATED = "purchase.record_created"
    PURCHASE_RECORD_UPDATED = "purchase.record_updated"
    EXPENSE_RECORDED = "expense.recorded"
    EXPENSE_UPDATED = "expense.updated"
    VENDOR_CREATED = "vendor.created"
    VENDOR_UPDATED = "vendor.updated"

    # Notifications & integrations
    NOTIFICATION_SENT = "notification.sent"
    NOTIFICATION_EMAIL_FAILED = "notification.email_failed"
    INTEGRATION_CREATED = "integration.created"
    INTEGRATION_UPDATED = "integration.updated"
    INTEGRATION_DELETED = "integration.deleted"
    INTEGRATION_TESTED = "integration.tested"
    INTEGRATION_EXECUTED = "integration.executed"
    WEBHOOK_DELIVERED = "integration.webhook_delivered"
    WEBHOOK_DELIVERY_FAILED = "integration.webhook_failed"
    WEBHOOK_RECEIVED = "integration.webhook_received"


class AuditEntity(StrEnum):
    USER = "user"
    ORGANIZATION = "organization"
    ORGANIZATION_MEMBER = "organization_member"
    ORGANIZATION_INVITATION = "organization_invitation"
    AI_PROVIDER = "ai_provider"
    REQUEST = "operation_request"
    DOCUMENT = "document"
    WORKFLOW_EXECUTION = "workflow_execution"
    WORKFLOW_DEFINITION = "workflow_definition"
    APPROVAL = "approval_request"
    PURCHASE_RECORD = "purchase_record"
    EXPENSE = "expense"
    VENDOR = "vendor"
    NOTIFICATION = "notification"
    INTEGRATION = "integration"
    WEBHOOK_DELIVERY = "webhook_delivery"
