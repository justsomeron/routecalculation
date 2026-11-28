/** Gemeinsame Datentransferobjekte (Server ↔ Oberfläche). Keine Server-Imports. */
import type { TransportState, EmergencyInfo } from "@/lib/gt/domain/reducer";
import type { Warning } from "@/lib/gt/domain/warnings";

export interface AckDto {
  userName: string;
  at: string;
}

export interface LocationDto {
  kind: "LIVE" | "ONCE";
  lat: number;
  lng: number;
  accuracyM: number;
  capturedAt: string;
  receivedAt: string;
  expiresAt: string;
  freshness: "LIVE" | "DELAYED" | "LOST" | "ONCE";
}

export interface LocationRequestDto {
  id: string;
  status: string;
  reason: string | null;
  createdAt: string;
  expiresAt: string;
  seenAt: string | null;
  respondedAt: string | null;
  fulfilledAt: string | null;
  visibleUntil: string | null;
  accuracyM: number | null;
  requestedByName: string;
  failReason: string | null;
}

export interface TransportSummary {
  id: string;
  reference: string;
  caseId: string;
  organization: { id: string; name: string; parentName: string | null };
  callSign: string | null;
  phone: string | null;
  kind: TransportState["kind"];
  orderContext: TransportState["orderContext"];
  lifecycle: TransportState["lifecycle"];
  group: string;
  verified: boolean;
  status: TransportState["status"];
  statusAt: string | null;
  statusReceivedAt: string | null;
  statusLate: boolean;
  phase: TransportState["phase"];
  interruption: TransportState["interruption"];
  eta: TransportState["eta"];
  nextDestination: TransportState["nextDestination"];
  pickup: string | null;
  destination: string | null;
  lastMessage: { eventId: string; text: string; receivedAt: string; actorLabel: string; channel: string } | null;
  unackedMessageIds: string[];
  emergencies: (EmergencyInfo & { acks: AckDto[] })[];
  warnings: Warning[];
  missing: string[];
  closingReport: TransportState["closingReport"];
  totalKm: number | null;
  locationSharing: TransportState["locationSharing"];
  locations: LocationDto[];
  locationRequest: LocationRequestDto | null;
  startedAt: string | null;
  endedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  lastActivityAt: string;
  hasCorrections: boolean;
  createdVia: string;
}

export interface TransportDetail {
  summary: TransportSummary;
  state: TransportState;
  acks: Record<string, AckDto[]>;
  locationRequests: LocationRequestDto[];
  links: { id: string; label: string; createdAt: string; expiresAt: string | null; revokedAt: string | null; useCount: number; lastUsedAt: string | null }[];
  activeDevices: number;
}

export interface CrewTransportDto {
  id: string;
  reference: string;
  organizationName: string;
  state: TransportState;
  live: { consentId: string; mine: boolean; startedAt: string; expiresAt: string; lastFixAt: string | null; lastReceivedAt: string | null } | null;
  onceVisibleUntil: string | null;
  locationRequest: LocationRequestDto | null;
  settings: { onceVisibleMinutes: number; liveEnabled: boolean; liveMaxHours: number; kmConfirmAbove: number };
  serverTime: string;
}

export interface NotificationItem {
  eventId: string;
  transportId: string;
  reference: string;
  caseId: string;
  organizationName: string;
  callSign: string | null;
  phone: string | null;
  status: number | null;
  type: "MESSAGE" | "EMERGENCY" | "EMERGENCY_UPDATE";
  text: string;
  occurredAt: string;
  receivedAt: string;
  channel: string;
  actorLabel: string;
  transportClosed: boolean;
  acks: AckDto[];
  emergency?: { newDestination: string | null; originalDestination: string | null; description: string };
}
