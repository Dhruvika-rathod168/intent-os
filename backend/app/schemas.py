from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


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
