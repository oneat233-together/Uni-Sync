/**
 * event-types.ts — All typed event interfaces used across UniSync.
 */

export type EventType =
  | "auth.user_registered"
  | "auth.user_verified"
  | "workspace.group_created"
  | "workspace.member_joined"
  | "workspace.file_uploaded"
  | "workspace.host_transfer_requested"
  | "workspace.host_transfer_completed"
  | "workspace.rdp_session_started"
  | "treasury.payment_initiated"
  | "treasury.payment_verified"
  | "treasury.receipt_issued"
  | "treasury.payout_requested"
  | "treasury.payout_cosigned"
  | "radar.alert_created"
  | "radar.sms_dispatched"
  | "commute.ride_posted"
  | "commute.seat_locked"
  | "commute.ride_departed"
  | "system.reconciliation_discrepancy";

export interface CoreEvent {
  /** UUID for this specific event instance */
  id: string;
  type: EventType;
  /** The workspace group this event belongs to, if any */
  groupId?: string;
  /** The user who triggered this event, if any */
  actorId?: string;
  /** Human-readable one-line description */
  summary: string;
  /** Arbitrary structured data relevant to the event */
  metadata: Record<string, unknown>;
  /** ISO-8601 timestamp */
  timestamp: string;
}
