export const API_URL: string =
  import.meta.env.VITE_API_URL ?? "http://localhost:8000";

export type UserRole = "viewer" | "analyst" | "admin";
export type TransactionStatus = "success" | "failed" | "pending" | "refunded";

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

export interface DemoResetResponse {
  seed: {
    users: number;
    products: number;
    transactions: number;
    failed_transactions: number;
    events: number;
    reports: number;
  };
}

export interface TransactionItem {
  id: number;
  customer: string;
  merchant: string;
  amount: number;
  currency: string;
  status: TransactionStatus;
  failure_code: string | null;
  created_at: string;
  product_id: number;
}

export interface TransactionEventItem {
  id: number;
  transaction_id: number;
  type: string;
  message: string;
  timestamp: string;
}

export interface RootCauseResult {
  cause: string;
  evidence: string[];
  suggested_resolution: string;
}

export interface TransactionFilters {
  status: string;
  date_from: string;
  date_to: string;
  min_amount: string;
  max_amount: string;
  merchant: string;
  search: string;
  limit: number;
}

export interface ProductItem {
  id: number;
  name: string;
  category: string;
  price: number;
  rating: number;
  stock: number;
  features: string[] | Record<string, unknown>;
}

export interface ProductCompareResult {
  products: ProductItem[];
  lowest_price_id: number;
  highest_rated_id: number;
  price_range: { min: number; max: number };
}

export interface ReportItem {
  id: number;
  name: string;
  period: string;
  created_by: number;
  created_at: string;
  data: Record<string, unknown>;
}

export interface GenerateReportParams {
  period: string;
  type: string;
}

export interface IntentStep {
  action: string;
  params: Record<string, unknown>;
  reason: string;
}

export interface IntentAppState {
  route: string;
  filters: Record<string, unknown>;
  selectedTransactionId: number | null;
  selectedProductIds: number[];
  activeReportId: number | null;
  selectedTransactionStatus?: string | null;
}

export interface IntentReplanRequest {
  utterance: string;
  failedStep: {
    action: string;
    params: Record<string, unknown>;
    error: { code: string; message: string };
  };
  completedSteps: IntentStep[];
  currentAppState: IntentAppState;
  userRole: UserRole;
}

export interface IntentParseResponse {
  intent: string;
  confidence: number;
  source: "llm" | "fallback";
  steps: IntentStep[];
  needs_clarification: boolean;
  clarification_question?: string | null;
  missing_params: string[];
}

export interface IntentParseRequest {
  utterance: string;
  currentAppState: IntentAppState;
  userRole: UserRole;
  force_fallback?: boolean;
}

export interface PlannedIntentStep extends IntentStep {
  stepId: string;
  status: "allowed" | "denied" | "auto_added" | "skipped_redundant";
  requiredPermission: string | null;
  allowedRoles?: string[] | null;
}

export interface IntentPlanResponse {
  workflow: PlannedIntentStep[];
  blocked: boolean;
  partial_executable_prefix: string[];
  summary: string;
  needs_clarification: boolean;
  missing_params: string[];
  clarification_question?: string | null;
}

export type AuditStatus =
  | "success"
  | "failed"
  | "skipped"
  | "denied"
  | "cancelled";
export type AuditRecoveryDecision = "retry" | "replan" | "skip" | "ask" | "abort";

export interface AuditPermissionResult {
  result: "allowed" | "denied";
  reason: string;
}

export interface AuditLogCreate {
  session_id: string;
  workflow_id: string;
  utterance: string;
  step_id: string | null;
  action: string | null;
  params: Record<string, unknown>;
  status: AuditStatus;
  permission_result: AuditPermissionResult | null;
  verification_result: "passed" | "failed" | "not_run";
  recovery_decision: AuditRecoveryDecision | null;
  error: Record<string, unknown> | null;
  duration_ms: number;
  row_type: "step" | "workflow_summary";
  workflow_outcome: "success" | "partial" | "failed" | "cancelled" | null;
  total_steps: number | null;
}

export interface AuditLogRow extends AuditLogCreate {
  id: number;
  user_id: number;
  role: UserRole;
  timestamp: string;
}

export interface AuditFilters {
  session_id?: string;
  workflow_id?: string;
  user_id?: number;
  status?: AuditStatus;
  action?: string;
  date_from?: string;
  date_to?: string;
  limit?: number;
  offset?: number;
}

export class ApiClientError extends Error {
  status: number;
  code: string;
  requiredPermission?: string;
  allowedRoles?: string[];

  constructor(
    status: number,
    code: string,
    message: string,
    requiredPermission?: string,
    allowedRoles?: string[]
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.requiredPermission = requiredPermission;
    this.allowedRoles = allowedRoles;
  }
}

interface RequestOptions extends RequestInit {
  token?: string | null;
}

async function parseErrorResponse(response: Response): Promise<ApiClientError> {
  let code = "REQUEST_FAILED";
  let message = `Request failed with status ${response.status}`;
  let requiredPermission: string | undefined;
  let allowedRoles: string[] | undefined;

  try {
    const payload = (await response.json()) as {
      code?: string;
      message?: string;
      required_permission?: string;
      allowed_roles?: string[];
    };
    if (payload.code) code = payload.code;
    if (payload.message) message = payload.message;
    if (payload.required_permission) requiredPermission = payload.required_permission;
    if (Array.isArray(payload.allowed_roles)) allowedRoles = payload.allowed_roles;
  } catch {
    // Ignore non-JSON error responses and fall back to status text.
  }

  return new ApiClientError(
    response.status,
    code,
    message,
    requiredPermission,
    allowedRoles
  );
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
    throw await parseErrorResponse(response);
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

export function resetDemoRequest(token: string): Promise<DemoResetResponse> {
  return apiRequest<DemoResetResponse>("/demo/reset", {
    method: "POST",
    token,
  });
}

function auditQuery(
  filters: AuditFilters & { format?: "csv" | "json" }
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function postAuditBatchRequest(
  token: string,
  rows: AuditLogCreate[]
): Promise<{ created: number }> {
  return apiRequest<{ created: number }>("/audit", {
    method: "POST",
    body: JSON.stringify({ rows }),
    token,
  });
}

export function fetchAuditRowsRequest(
  token: string,
  filters: AuditFilters = {}
): Promise<AuditLogRow[]> {
  return apiRequest<AuditLogRow[]>(`/audit${auditQuery(filters)}`, { token });
}

export async function exportAuditRowsRequest(
  token: string,
  format: "csv" | "json",
  filters: AuditFilters = {}
): Promise<{ blob: Blob; filename: string }> {
  const response = await fetch(
    `${API_URL}/audit/export${auditQuery({ ...filters, format })}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!response.ok) throw await parseErrorResponse(response);
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const match = disposition.match(/filename="?([^"]+)"?/i);
  return {
    blob: await response.blob(),
    filename: match?.[1] ?? `audit-log.${format}`,
  };
}

export function replanIntentRequest(
  token: string,
  payload: IntentReplanRequest
): Promise<IntentParseResponse> {
  return apiRequest<IntentParseResponse>("/intent/replan", {
    method: "POST",
    body: JSON.stringify(payload),
    token,
  });
}

export function parseIntentRequest(
  token: string,
  payload: IntentParseRequest
): Promise<IntentParseResponse> {
  return apiRequest<IntentParseResponse>("/intent/parse", {
    method: "POST",
    body: JSON.stringify(payload),
    token,
  });
}

export function planIntentRequest(
  token: string,
  payload: {
    steps: IntentStep[];
    currentAppState: IntentAppState;
    userRole: UserRole;
  }
): Promise<IntentPlanResponse> {
  return apiRequest<IntentPlanResponse>("/intent/plan", {
    method: "POST",
    body: JSON.stringify(payload),
    token,
  });
}

export function fetchTransactionsRequest(
  token: string,
  filters: Partial<TransactionFilters> = {}
): Promise<TransactionItem[]> {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.date_from) params.set("date_from", filters.date_from);
  if (filters.date_to) params.set("date_to", filters.date_to);
  if (filters.min_amount) params.set("min_amount", filters.min_amount);
  if (filters.max_amount) params.set("max_amount", filters.max_amount);
  if (filters.merchant) params.set("merchant", filters.merchant);
  if (filters.search) params.set("search", filters.search);
  if (filters.limit) params.set("limit", String(filters.limit));

  const query = params.toString();
  return apiRequest<TransactionItem[]>(
    query ? `/transactions?${query}` : "/transactions",
    { token }
  );
}

export function fetchTransactionRequest(
  token: string,
  id: number
): Promise<TransactionItem> {
  return apiRequest<TransactionItem>(`/transactions/${id}`, { token });
}

export function fetchTransactionEventsRequest(
  token: string,
  id: number
): Promise<TransactionEventItem[]> {
  return apiRequest<TransactionEventItem[]>(`/transactions/${id}/events`, {
    token,
  });
}

export function fetchTransactionRootCauseRequest(
  token: string,
  id: number
): Promise<RootCauseResult> {
  return apiRequest<RootCauseResult>(`/transactions/${id}/root-cause`, {
    token,
  });
}

export function refundTransactionRequest(
  token: string,
  id: number
): Promise<TransactionItem> {
  return apiRequest<TransactionItem>(`/transactions/${id}/refund`, {
    method: "POST",
    token,
  });
}

export function fetchProductsRequest(token: string): Promise<ProductItem[]> {
  return apiRequest<ProductItem[]>("/products", { token });
}

export function compareProductsRequest(
  token: string,
  ids: number[]
): Promise<ProductCompareResult> {
  return apiRequest<ProductCompareResult>("/products/compare", {
    method: "POST",
    body: JSON.stringify({ ids }),
    token,
  });
}

export function fetchReportsRequest(token: string): Promise<ReportItem[]> {
  return apiRequest<ReportItem[]>("/reports", { token });
}

export function generateReportRequest(
  token: string,
  params: GenerateReportParams
): Promise<ReportItem> {
  return apiRequest<ReportItem>("/reports/generate", {
    method: "POST",
    body: JSON.stringify(params),
    token,
  });
}

export async function exportReportCsvRequest(
  token: string,
  id: number
): Promise<{ blob: Blob; filename: string }> {
  const response = await fetch(`${API_URL}/reports/${id}/export`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const filename = match?.[1] ?? `report-${id}.csv`;
  const blob = await response.blob();
  return { blob, filename };
}
