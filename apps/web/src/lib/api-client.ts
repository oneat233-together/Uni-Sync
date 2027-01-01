/**
 * api-client.ts — typed fetch wrapper for every UniSync API surface.
 * All server interaction in the web app goes through this module.
 */

function getApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  if (process.env.NODE_ENV !== "production") return "http://localhost:4000";
  throw new Error(
    "UniSync API URL is not configured. Set NEXT_PUBLIC_API_URL on the Web service and redeploy.",
  );
}

type RequestOptions = {
  method?: string;
  body?: unknown;
  token?: string;
};

/** Session token accessor — SSR-safe (sessionStorage exists only in browsers). */
function sessionToken(): string {
  try {
    if (typeof window !== "undefined" && typeof sessionStorage !== "undefined") {
      return sessionStorage.getItem("unisync_token") ?? "";
    }
  } catch { /* storage unavailable */ }
  return "";
}

export async function apiRequest<T = unknown>(
  path: string,
  opts: RequestOptions = {}
): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = opts.token ?? sessionToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const base = getApiBaseUrl();
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method: opts.method ?? "GET",
      headers,
      body: opts.body != null ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new Error(
      `Could not reach UniSync API at ${base}. Confirm the API service is running and its CORS settings allow this Web origin.`,
    );
  }

  if (!res.ok) {
    if (res.headers.get("x-render-routing") === "no-server") {
      throw new Error(
        `The configured UniSync API at ${base} has no running Render service. Deploy the API service and redeploy the Web service with its URL.`,
      );
    }
    if (res.status === 405) {
      throw new Error(
        `The configured UniSync API at ${base} rejected this API request with 405. NEXT_PUBLIC_API_URL may point to the Web service instead of the API service.`,
      );
    }
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((err as { error?: string }).error ?? "Request failed");
  }
  return res.json() as Promise<T>;
}

// ── Auth ──────────────────────────────────────────────────────────────────────

export const register = (body: {
  studentId: string; phone: string; name: string; password: string;
}) => apiRequest<{ userId: string }>("/auth/register", { method: "POST", body });

export const loginWithPassword = (body: { identifier: string; password: string }) =>
  apiRequest<{ token: string; user: User }>("/auth/login", { method: "POST", body });

export const verifyOtp = (body: { phone: string; code: string }) =>
  apiRequest<{ token: string; user: User }>("/auth/verify", { method: "POST", body });

// ── Registry ────────────────────────────────────────────────────────────────

export const getRegistry = () =>
  apiRequest<{ universal: string[]; faculties: Record<string, string[]> }>("/registry");

export const getRegistryDetailed = () =>
  apiRequest<{ universal: RegistrySoftware[]; faculties: Record<string, RegistrySoftware[]> }>("/registry");

// ── Groups / Workspace ──────────────────────────────────────────────────────

export const getGroups = (token: string) => apiRequest<Group[]>("/groups", { token });

export const getOverviewSummary = (token: string) =>
  apiRequest<{
    activeGroups: number; treasuryBalance: number; upcomingAlerts: number;
    openRides: number; recentActivities: Activity[];
  }>("/overview/summary", { token });

export const createGroup = (body: CreateGroupBody, token: string) =>
  apiRequest<Group>("/groups", { method: "POST", body, token });

export const joinGroup = (code: string, token: string) =>
  apiRequest<Group>(`/groups/${code}/join`, { method: "POST", token });

export const getGroup = (id: string, token: string) =>
  apiRequest<Group>(`/groups/${id}`, { token });

export const assignActiveHost = (groupId: string, hostUserId: string, token: string) =>
  apiRequest<{ activeHostId: string }>(
    `/groups/${groupId}/active-host`,
    { method: "POST", body: { hostUserId }, token }
  );

export const openBrowserRdp = (groupId: string, softwareName: string | undefined, token: string) =>
  apiRequest<{ url: string; connectionIdentifier: string; expiresInSeconds: number }>(
    `/groups/${groupId}/guacamole-session`,
    { method: "POST", body: softwareName ? { softwareName } : {}, token }
  );

export const getHostSelection = (
  groupId: string,
  softwareName: string | undefined,
  token: string
) => apiRequest<{
  hostUserId: string | null;
  executablePath?: string;
  tailscaleIp?: string;
  rdpEnabled?: boolean;
  smbShareUri?: string;
  sftpHost?: string;
  sftpPort?: number;
  sftpUsername?: string;
  cloudSyncEnabled?: boolean;
  projectRootPath?: string;
}>(
  `/groups/${groupId}/host-selection${softwareName ? `?softwareName=${encodeURIComponent(softwareName)}` : ""}`,
  { token }
);

export interface WorkspaceFile {
  id: string;
  groupId: string;
  name: string;
  extension: string;
  mimeType: string;
  sizeBytes: number;
  executionMode: string;
  lockedBy: string | null;
  lockedAt: string | null;
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export const getWorkspaceFiles = (groupId: string, token: string) =>
  apiRequest<WorkspaceFile[]>(`/groups/${groupId}/files`, { token });

export const getWorkspaceFileOpenUrl = (groupId: string, fileId: string, token: string) =>
  apiRequest<{ url: string; expiresInSeconds: number }>(
    `/groups/${groupId}/files/${fileId}/open-url`,
    { token }
  );

export const requestHostTransfer = (
  id: string,
  body: { requestedBy: string; targetHostId: string; sizeBytes: number },
  token: string
) => apiRequest(`/groups/${id}/host-transfer`, { method: "POST", body, token });

export const acceptHostTransfer = (
  id: string,
  body: { targetHostId: string; checksum: string },
  token: string
) => apiRequest(`/groups/${id}/host-transfer/accept`, { method: "POST", body, token });

// ── Treasury ────────────────────────────────────────────────────────────────

export const createContribution = (
  body: { groupId: string; title: string; targetAmount: number; perMemberAmount: number },
  token: string
) => apiRequest<Contribution>("/treasury/contributions", { method: "POST", body, token });

export const initiatePayment = (
  body: {
    groupId: string; contributionId: string; userId: string;
    amount: number; idempotencyKey: string;
  },
  token: string
) => apiRequest<Payment>("/treasury/payments", { method: "POST", body, token });

export const getPaymentStatus = (reference: string, token: string) =>
  apiRequest<{ reference: string; status: string; providerStatus?: "PENDING" | "SUCCESSFUL" | "FAILED" }>(
    `/treasury/payments/${encodeURIComponent(reference)}/status`, { token }
  );

// ── Radar ───────────────────────────────────────────────────────────────────

export const getAlerts = () => apiRequest<RadarAlert[]>("/radar/alerts");

export const subscribeRadar = (
  body: { program: string; level: string },
  token: string
) => apiRequest<{ reference: string; amount: number; description: string; status: string }>(
  "/radar/subscribe", { method: "POST", body, token }
);

export const createAlert = (
  body: {
    program: string; level: string; course: string; eventType: string;
    dateTime: string; venue: string; action: string;
  },
  token: string
) => apiRequest<RadarAlert>("/radar/alerts", { method: "POST", body, token });

// ── Commute ─────────────────────────────────────────────────────────────────

export const getRides = () => apiRequest<Ride[]>("/commute/rides");

export const createRide = (
  body: {
    ownerId: string; corridor: string; destination: string;
    departureAt: string; seats: number; estimatedFare?: number;
  },
  token: string
) => apiRequest<Ride>("/commute/rides", { method: "POST", body, token });

export const lockRideSeat = (rideId: string, token: string) =>
  apiRequest<{ status: string; ride?: Ride; escrowStatus?: string; chatChannel: string }>(
    `/commute/rides/${rideId}/lock`, { method: "POST", body: {}, token }
);

export const createRideTrackingLink = (rideId: string, token: string) =>
  apiRequest<{ ticket: string; expiresInSeconds: number }>(
    `/commute/rides/${rideId}/tracking-link`, { method: "POST", body: {}, token }
  );

export const sendRideLocation = (
  rideId: string,
  location: { lat: number; lng: number },
  token: string
) => apiRequest<{ stored: boolean; broadcast: boolean; rideId: string }>(
  `/commute/rides/${rideId}/location`, { method: "POST", body: location, token }
);

// ── Audit ───────────────────────────────────────────────────────────────────

export const getAudit = (groupId: string, token: string) =>
  apiRequest<Activity[]>(`/audit/${groupId}`, { token });

// ── Academics ──────────────────────────────────────────────────────────────

export const getAssignments = (token: string) =>
  apiRequest<Assignment[]>("/academics/assignments", { token });

export const createAssignment = (
  body: { course: string; title: string; brief?: string; dueAt: string; groupId?: string },
  token: string
) => apiRequest<Assignment>("/academics/assignments", { method: "POST", body, token });

export const getSubmissions = (assignmentId: string | undefined, token: string) =>
  apiRequest<Submission[]>(
    assignmentId
      ? `/academics/submissions?assignmentId=${encodeURIComponent(assignmentId)}`
      : "/academics/submissions",
    { token }
  );

export const createSubmission = (
  body: { assignmentId: string; contentUrl: string; notes?: string },
  token: string
) => apiRequest<Submission>("/academics/submissions", { method: "POST", body, token });

export const sendFeedback = (
  submissionId: string,
  body: { comment: string; grade?: string },
  token: string
) => apiRequest<FeedbackItem>(`/academics/submissions/${submissionId}/feedback`, { method: "POST", body, token });

// ── Profile, Settings, Support, Assistant ───────────────────────────────────

export const updateProfile = (
  body: { name?: string; phone?: string; bio?: string; program?: string; year?: string; avatarUrl?: string },
  token: string
) => apiRequest<{ saved: boolean }>("/profile", { method: "PUT", body, token });

export const getPaymentMethods = () =>
  apiRequest<PaymentMethod[]>("/settings/payment-methods");

export const addPaymentMethod = (
  body: { kind: "momo" | "card"; provider: string; detail: string; isDefault: boolean }
) => apiRequest<PaymentMethod>("/settings/payment-methods", { method: "POST", body });

export const deletePaymentMethod = (id: string) =>
  apiRequest<{ deleted: boolean }>(`/settings/payment-methods/${id}`, { method: "DELETE" });

export const getSoftwareNeeds = () =>
  apiRequest<{ softwareNames: string[] }>("/settings/software");

export const saveSoftwareNeeds = (softwareNames: string[]) =>
  apiRequest<{ saved: boolean; count: number }>("/settings/software", { method: "PUT", body: { softwareNames } });

export const getAiModel = () =>
  apiRequest<{ providerUrl: string; model: string; hasKey: boolean }>("/settings/ai-model");

export const saveAiModel = (body: { providerUrl: string; model: string; apiKey?: string }) =>
  apiRequest<{ saved: boolean }>("/settings/ai-model", { method: "PUT", body });

export const sendSupportFeedback = (
  body: {
    category: "problem" | "suggestion" | "question";
    severity: "blocker" | "major" | "minor" | "suggestion";
    title: string; body: string;
  }
) => apiRequest<SupportTicket>("/feedback", { method: "POST", body });

export const listFeedback = () => apiRequest<SupportTicket[]>("/feedback");

export const askAssistant = (question: string) =>
  apiRequest<{ answer: string; suggestions: string[] }>("/assistant/ask", { method: "POST", body: { question } });

// ── Types ───────────────────────────────────────────────────────────────────

export interface User {
  id: string;
  studentId: string;
  phone: string;
  name: string;
  role: "student" | "course_rep" | "lecturer" | "admin";
  verified: boolean;
  bio?: string;
  program?: string;
  year?: string;
  avatarUrl?: string;
  createdAt: string;
}

export interface PaymentMethod {
  id: string;
  kind: "momo" | "card";
  provider: string;
  detail: string;
  isDefault: boolean;
}

export interface SupportTicket {
  id: string;
  category: "problem" | "suggestion" | "question";
  severity: "blocker" | "major" | "minor" | "suggestion";
  title: string;
  body: string;
  status: string;
  createdAt: string;
  reporterId: string;
}

export interface RegistrySoftware {
  name: string;
  executionMode: string;
  providerUrl: string | null;
  fallbackName: string | null;
  fallbackUrl: string | null;
}

export interface Group {
  id: string; code: string; name: string;
  institution: string; faculty: string; department: string; program: string;
  topic: string; ownerId: string; memberIds: string[];
  softwareIds: Array<{ name: string; executable: string } | string>;
  activeHostId?: string; createdAt: string;
}

export interface CreateGroupBody {
  name: string; institution: string;
  faculty: string; department: string; program: string;
  topic: string; softwareIds: Array<{ name: string; executable: string }>;
}

export interface Contribution {
  id: string; groupId: string; title: string;
  targetAmount: number; perMemberAmount: number;
  status: "open" | "closed"; createdAt: string;
}

export interface Payment {
  id: string; groupId: string; contributionId: string; userId: string;
  amount: number; platformFee: number; reference: string;
  status: string; idempotencyKey: string; createdAt: string; checkoutUrl?: string;
}

export interface RadarAlert {
  id: string; program: string; level: string; course: string;
  eventType: string; dateTime: string; venue: string; action: string;
  sms: string; status: string; createdAt: string;
}

export interface Ride {
  id: string; ownerId: string; corridor: string; destination: string;
  departureAt: string;
  destination_lat?: string | null;
  destination_lng?: string | null;
  estimatedFare?: number | null;
  seats: number; status: string; createdAt: string;
}

export interface Activity {
  id: string; actorId: string; groupId: string; action: string;
  details: Record<string, unknown>; previousHash: string; hash: string;
  createdAt: string;
}

export interface Assignment {
  id: string; lecturerId: string; groupId?: string | null;
  course: string; title: string; brief: string; dueAt: string;
  status: "open" | "closed" | "graded"; createdAt: string;
  _count?: { submissions: number };
}

export interface Submission {
  id: string; assignmentId: string; studentId: string;
  contentUrl: string; notes: string;
  status: "submitted" | "reviewed" | "late";
  gmailStatus: string; submittedAt: string; feedback: FeedbackItem[];
}

export interface FeedbackItem {
  id: string; submissionId: string; lecturerId: string;
  comment: string; grade?: string | null;
  gmailStatus: string; createdAt: string;
}
