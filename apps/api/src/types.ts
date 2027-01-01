export type Role = "student" | "course_rep" | "lecturer" | "admin";

export interface User {
  id: string;
  studentId: string;
  phone: string;
  name: string;
  role: Role;
  verified: boolean;
  createdAt: string;
}

export interface UserCredentials {
  user: User;
  passwordHash: string;
}

export interface Group {
  id: string;
  code: string;
  name: string;
  institution: string;
  faculty: string;
  department: string;
  program: string;
  topic: string;
  ownerId: string;
  memberIds: string[];
  softwareIds: Array<{ name: string; executable: string }>;
  activeHostId?: string;
  createdAt: string;
}

export interface Activity {
  id: string;
  actorId: string;
  groupId: string;
  action: string;
  details: Record<string, unknown>;
  previousHash: string;
  hash: string;
  createdAt: string;
}

export interface WorkspaceFile {
  id: string;
  groupId: string;
  name: string;
  extension: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
  executionMode: string;
  lockedBy?: string;
  lockedAt?: string;
  version: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface Contribution {
  id: string;
  groupId: string;
  title: string;
  targetAmount: number;
  perMemberAmount: number;
  status: "open" | "closed";
  createdAt: string;
}

export interface Payment {
  id: string;
  groupId: string | null;
  contributionId: string | null;
  userId: string;
  amount: number;
  platformFee: number;
  reference: string;
  status: "initiated" | "pending_gateway" | "webhook_verified" | "receipt_issued";
  idempotencyKey: string;
  purpose?: string;
  createdAt: string;
}

export interface PayoutRequest {
  id: string;
  groupId: string;
  requesterId: string;
  coSignerId?: string;
  amount: number;
  reason: string;
  status: "awaiting_cosigner" | "co_signed" | "disbursed" | "rejected";
  createdAt: string;
}

export interface Alert {
  createdBy: string;
  id: string;
  program: string;
  level: string;
  course: string;
  eventType: string;
  dateTime: string;
  venue: string;
  action: string;
  sms: string;
  status: "queued" | "sent" | "failed";
  createdAt: string;
}

export interface Ride {
  id: string;
  ownerId: string;
  corridor: string;
  destination: string;
  departureAt: string;
  seats: number;
  estimatedFare?: number | null;
  status: "open" | "locked" | "departed" | "archived";
  createdAt: string;
}
