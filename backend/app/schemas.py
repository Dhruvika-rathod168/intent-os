from pydantic import BaseModel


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
