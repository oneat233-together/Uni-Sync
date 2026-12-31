import { createHash, randomBytes, randomUUID } from "node:crypto";
import { issueOtp, verifyOtp } from "./services/otp.js";
import type {
  Activity,
  Alert,
  Contribution,
  Group,
  Payment,
  PayoutRequest,
  Ride,
  User,
  UserCredentials,
  WorkspaceFile,
} from "./types.js";

const now = () => new Date().toISOString();

export class UniSyncStore {
  users = new Map<string, User>();
  groups = new Map<string, Group>();
  activities = new Map<string, Activity>();
  contributions = new Map<string, Contribution>();
  payments = new Map<string, Payment>();
  payoutRequests = new Map<string, PayoutRequest>();
  alerts = new Map<string, Alert>();
  rides = new Map<string, Ride>();
  rideParticipants = new Map<string, Set<string>>();
  rideLocations = new Map<string, { lat: number; lng: number; actorId: string; ts: number }[]>();
  files = new Map<string, WorkspaceFile & { content: Buffer }>();
  private passwordHashes = new Map<string, string>();

  createUser(input: Omit<User, "id" | "verified" | "createdAt">) {
    const user: User = {
      ...input,
      id: randomUUID(),
      verified: false,
      createdAt: now(),
    };
    this.users.set(user.id, user);
    return user;
  }

  createUserWithPassword(input: Omit<User, "id" | "verified" | "createdAt">, passwordHash: string) {
    const user = this.createUser(input);
    this.passwordHashes.set(user.id, passwordHash);
    return user;
  }

  findUserCredentials(identifier: string): UserCredentials | null {
    const user = [...this.users.values()].find(
      (candidate) => candidate.phone === identifier || candidate.studentId === identifier
    );
    if (!user) return null;
    const passwordHash = this.passwordHashes.get(user.id);
    return passwordHash ? { user, passwordHash } : null;
  }

  issueOtp(phone: string) {
    return issueOtp(phone);
  }

  verifyOtp(phone: string, code: string) {
    return verifyOtp(phone, code);
  }

  createGroup(input: Omit<Group, "id" | "code" | "createdAt">) {
    const code = `ATU-${input.program.slice(0, 3).toUpperCase()}-${randomBytes(3).toString("hex").toUpperCase()}`;
    const group: Group = {
      ...input,
      id: randomUUID(),
      code,
      createdAt: now(),
    };
    this.groups.set(group.id, group);
    return group;
  }

  appendActivity(input: Omit<Activity, "id" | "previousHash" | "hash" | "createdAt">) {
    const previous = [...this.activities.values()]
      .filter((activity) => activity.groupId === input.groupId)
      .at(-1);
    const previousHash = previous?.hash ?? "GENESIS";
    const payload = JSON.stringify({
      actorId: input.actorId,
      groupId: input.groupId,
      action: input.action,
      details: input.details,
      previousHash,
    });
    const activity: Activity = {
      ...input,
      id: randomUUID(),
      previousHash,
      hash: createHash("sha256").update(payload).digest("hex"),
      createdAt: now(),
    };
    this.activities.set(activity.id, activity);
    return activity;
  }

  createContribution(input: Omit<Contribution, "id" | "createdAt">) {
    const contribution: Contribution = { ...input, id: randomUUID(), createdAt: now() };
    this.contributions.set(contribution.id, contribution);
    return contribution;
  }

  createPayment(input: Omit<Payment, "id" | "createdAt">) {
    const payment: Payment = { ...input, id: randomUUID(), createdAt: now() };
    this.payments.set(payment.id, payment);
    return payment;
  }

  createPayoutRequest(input: Omit<PayoutRequest, "id" | "createdAt">) {
    const payout: PayoutRequest = { ...input, id: randomUUID(), createdAt: now() };
    this.payoutRequests.set(payout.id, payout);
    return payout;
  }

  createAlert(input: Omit<Alert, "id" | "createdAt">) {
    const alert: Alert = { ...input, id: randomUUID(), createdAt: now() };
    this.alerts.set(alert.id, alert);
    return alert;
  }

  createRide(input: Omit<Ride, "id" | "createdAt">) {
    const ride: Ride = { ...input, id: randomUUID(), createdAt: now() };
    this.rides.set(ride.id, ride);
    return ride;
  }

  lockRideSeat(rideId: string, userId: string): Ride | null {
    const ride = this.rides.get(rideId);
    if (!ride || ride.status !== "open" || new Date(ride.departureAt).getTime() <= Date.now()) return null;
    if (ride.ownerId === userId) throw new Error("Ride owners cannot lock a seat on their own ride");
    if (this.rideParticipants.get(rideId)?.has(userId)) throw new Error("Seat is already locked by this user");
    if (ride.seats <= 0) throw new Error("No seats remaining");
    ride.seats -= 1;
    if (ride.seats === 0) ride.status = "locked";
    const participants = this.rideParticipants.get(rideId) ?? new Set<string>();
    participants.add(userId);
    this.rideParticipants.set(rideId, participants);
    return ride;
  }

  hasRideAccess(rideId: string, userId: string): boolean {
    const ride = this.rides.get(rideId);
    return Boolean(
      ride &&
      ["open", "locked"].includes(ride.status) &&
      (ride.ownerId === userId || this.rideParticipants.get(rideId)?.has(userId))
    );
  }

  recordRideLocation(rideId: string, userId: string, lat: number, lng: number) {
    if (!this.hasRideAccess(rideId, userId)) return null;
    const location = { lat, lng, actorId: userId, ts: Date.now() };
    const locations = this.rideLocations.get(rideId) ?? [];
    locations.push(location);
    this.rideLocations.set(rideId, locations.slice(-100));
    return { ...location, rideId };
  }

  createWorkspaceFile(input: Omit<WorkspaceFile, "id" | "createdAt" | "updatedAt" | "version">, content: Buffer) {
    const timestamp = now();
    const file: WorkspaceFile & { content: Buffer } = {
      ...input,
      id: randomUUID(),
      version: 1,
      createdAt: timestamp,
      updatedAt: timestamp,
      content: Buffer.from(content),
    };
    this.files.set(file.id, file);
    return file;
  }

  listWorkspaceFiles(groupId: string): WorkspaceFile[] {
    return [...this.files.values()]
      .filter((file) => file.groupId === groupId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(({ content: _content, ...file }) => file);
  }

  findWorkspaceFile(groupId: string, fileId: string) {
    const file = this.files.get(fileId);
    return file?.groupId === groupId ? file : null;
  }

  lockWorkspaceFile(groupId: string, fileId: string, userId: string) {
    const file = this.findWorkspaceFile(groupId, fileId);
    if (!file || (file.lockedBy && file.lockedBy !== userId)) return null;
    file.lockedBy = userId;
    file.lockedAt = now();
    file.updatedAt = now();
    return file;
  }

  unlockWorkspaceFile(groupId: string, fileId: string, userId: string) {
    const file = this.findWorkspaceFile(groupId, fileId);
    if (!file || file.lockedBy !== userId) return null;
    file.lockedBy = undefined;
    file.lockedAt = undefined;
    file.updatedAt = now();
    return file;
  }
}
