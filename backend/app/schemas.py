from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class HealthResponse(BaseModel):
    """Response payload for the /health check endpoint."""

    status: str


class ErrorResponse(BaseModel):
    """Standardized API error response payload."""

    code: str
    message: str


class LoginRequest(BaseModel):
    """Credentials payload for POST /auth/login."""

    email: str
    password: str


class UserOut(BaseModel):
    """Authenticated user profile and resolved permissions."""

    id: int
    name: str
    email: str
    role: str
    permissions: list[str]


class TokenResponse(BaseModel):
    """JWT access token and user details returned on login."""

    access_token: str
    token_type: str = "bearer"
    user: UserOut


class TransactionOut(BaseModel):
    """Serialized payment transaction record."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    customer: str
    merchant: str
    amount: float
    currency: str
    status: str
    failure_code: str | None
    created_at: datetime
    product_id: int


class TransactionEventOut(BaseModel):
    """Serialized transaction lifecycle event."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    transaction_id: int
    type: str
    message: str
    timestamp: datetime


class RootCauseOut(BaseModel):
    """Failure root-cause analysis derived from transaction events."""

    cause: str
    evidence: list[str]
    suggested_resolution: str


class ProductOut(BaseModel):
    """Serialized product catalog item."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    category: str
    price: float
    rating: float
    stock: int
    features: list[str] | dict[str, Any]


class ProductCompareRequest(BaseModel):
    """Product IDs to compare side by side."""

    ids: list[int]


class ProductCompareOut(BaseModel):
    """Comparison result for 2 to 4 products."""

    products: list[ProductOut]
    lowest_price_id: int
    highest_rated_id: int
    price_range: dict[str, float]


class ReportGenerateRequest(BaseModel):
    """Parameters to generate and persist an analytics report."""

    period: str
    type: str


class ReportOut(BaseModel):
    """Serialized analytics report."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    period: str
    created_by: int
    created_at: datetime
    data: dict[str, Any]


class IntentAppState(BaseModel):
    """Current frontend state supplied for intent planning."""

    route: str
    filters: dict[str, Any] = Field(default_factory=dict)
    selectedTransactionId: int | None = None
    selectedProductIds: list[int] = Field(default_factory=list)
    activeReportId: int | None = None


class IntentParseRequest(BaseModel):
    """Natural-language goal and the app context used to resolve it."""

    model_config = ConfigDict(extra="forbid")

    utterance: str = Field(min_length=1)
    currentAppState: IntentAppState
    userRole: str
    force_fallback: bool = False


class IntentPlanStep(BaseModel):
    """One registered action and its parameters in the proposed workflow."""

    model_config = ConfigDict(extra="forbid")

    action: str
    params: dict[str, Any]
    reason: str


class IntentParseResponse(BaseModel):
    """Validated intent plan returned by POST /intent/parse."""

    model_config = ConfigDict(extra="forbid")

    intent: str
    confidence: float = Field(ge=0, le=1)
    source: Literal["llm", "fallback"]
    steps: list[IntentPlanStep]
    needs_clarification: bool
    clarification_question: str | None = None
    missing_params: list[str] = Field(default_factory=list)


class IntentPlanAppState(BaseModel):
    """Application state used to resolve plan prerequisites."""

    route: str
    filters: dict[str, Any] = Field(default_factory=dict)
    selectedTransactionId: int | None = None
    selectedProductIds: list[int] = Field(default_factory=list)
    activeReportId: int | None = None
    selectedTransactionStatus: str | None = None


class IntentPlanRequest(BaseModel):
    """Requested actions and state context for pre-execution planning."""

    model_config = ConfigDict(extra="forbid")

    steps: list[IntentPlanStep]
    currentAppState: IntentPlanAppState
    userRole: str


class PlannedWorkflowStep(BaseModel):
    """Permission-checked action in a planned workflow."""

    stepId: str
    action: str
    params: dict[str, Any]
    status: Literal["allowed", "denied", "auto_added", "skipped_redundant"]
    reason: str
    requiredPermission: str | None
    allowedRoles: list[str] | None = None


class IntentPlanResponse(BaseModel):
    """Resolved workflow and its executable prefix."""

    workflow: list[PlannedWorkflowStep]
    blocked: bool
    partial_executable_prefix: list[str]
    summary: str
    needs_clarification: bool = False
    missing_params: list[str] = Field(default_factory=list)
    clarification_question: str | None = None


class IntentActionError(BaseModel):
    """Error details from a failed action execution."""

    code: str
    message: str


class IntentFailedStep(BaseModel):
    """Failed registered action and its execution error."""

    action: str
    params: dict[str, Any]
    error: IntentActionError


class IntentReplanRequest(BaseModel):
    """Execution context used to request an alternative registered workflow."""

    model_config = ConfigDict(extra="forbid")

    utterance: str = Field(min_length=1)
    failedStep: IntentFailedStep
    completedSteps: list[IntentPlanStep] = Field(default_factory=list)
    currentAppState: IntentPlanAppState
    userRole: str


class AuditPermissionResult(BaseModel):
    """Result of validating a step's required permission."""

    result: Literal["allowed", "denied"]
    reason: str


class AuditLogCreate(BaseModel):
    """Client-supplied audit data; identity and timestamp are server-owned."""

    model_config = ConfigDict(extra="forbid")

    session_id: str = Field(min_length=1, max_length=100)
    workflow_id: str = Field(min_length=1, max_length=100)
    utterance: str = Field(min_length=1)
    step_id: str | None = Field(default=None, max_length=100)
    action: str | None = Field(default=None, max_length=100)
    params: dict[str, Any] = Field(default_factory=dict)
    status: Literal["success", "failed", "skipped", "denied", "cancelled"]
    permission_result: AuditPermissionResult | None = None
    verification_result: Literal["passed", "failed", "not_run"]
    recovery_decision: Literal["retry", "replan", "skip", "ask", "abort"] | None = None
    error: dict[str, Any] | None = None
    duration_ms: int = Field(ge=0)
    row_type: Literal["step", "workflow_summary"]
    workflow_outcome: Literal["success", "partial", "failed", "cancelled"] | None = None
    total_steps: int | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def validate_row_type_fields(self) -> "AuditLogCreate":
        if self.row_type == "step" and (self.step_id is None or self.action is None):
            raise ValueError("Step audit rows require step_id and action.")
        if self.row_type == "workflow_summary" and (
            self.workflow_outcome is None or self.total_steps is None
        ):
            raise ValueError(
                "Workflow summary rows require workflow_outcome and total_steps."
            )
        return self


class AuditBatchRequest(BaseModel):
    """A bounded batch of append-only workflow audit rows."""

    model_config = ConfigDict(extra="forbid")

    rows: list[AuditLogCreate] = Field(min_length=1, max_length=500)


class AuditBatchResponse(BaseModel):
    created: int


class AuditLogOut(BaseModel):
    """Persisted audit row returned by read and export endpoints."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    session_id: str
    workflow_id: str
    user_id: int
    role: str
    utterance: str
    step_id: str | None
    action: str | None
    params: dict[str, Any]
    status: Literal["success", "failed", "skipped", "denied", "cancelled"]
    permission_result: AuditPermissionResult | None
    verification_result: Literal["passed", "failed", "not_run"]
    recovery_decision: Literal["retry", "replan", "skip", "ask", "abort"] | None
    error: dict[str, Any] | None
    duration_ms: int
    row_type: Literal["step", "workflow_summary"]
    workflow_outcome: Literal["success", "partial", "failed", "cancelled"] | None
    total_steps: int | None
    timestamp: datetime
