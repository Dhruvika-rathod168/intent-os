export const API_URL: string =
  import.meta.env.VITE_API_URL ?? "http://localhost:8000";

export type UserRole = "viewer" | "analyst" | "admin";

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  permissions: string[];
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  user: AuthUser;
}

export interface HealthStatus {
  status: string;
}

export class ApiClientError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

interface RequestOptions extends RequestInit {
  token?: string | null;
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {}
): Promise<T> {
  const { token, headers, ...rest } = options;
  const mergedHeaders = new Headers(headers);
  if (!mergedHeaders.has("Content-Type") && rest.body) {
    mergedHeaders.set("Content-Type", "application/json");
  }
  if (token) {
    mergedHeaders.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${API_URL}${path}`, {
    ...rest,
    headers: mergedHeaders,
  });

  if (!response.ok) {
    let code = "REQUEST_FAILED";
    let message = `Request failed with status ${response.status}`;
    try {
      const payload = (await response.json()) as {
        code?: string;
        message?: string;
      };
      if (payload.code) code = payload.code;
      if (payload.message) message = payload.message;
    } catch {
      // Ignore non-JSON error responses and fall back to status text.
    }
    throw new ApiClientError(response.status, code, message);
  }

  return (await response.json()) as T;
}

export function loginRequest(
  email: string,
  password: string
): Promise<TokenResponse> {
  return apiRequest<TokenResponse>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function fetchMeRequest(token: string): Promise<AuthUser> {
  return apiRequest<AuthUser>("/auth/me", { token });
}

export function fetchHealth(): Promise<HealthStatus> {
  return apiRequest<HealthStatus>("/health");
}
