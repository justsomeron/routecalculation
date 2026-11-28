-- CreateEnum
CREATE TYPE "ModulePermission" AS ENUM ('GROUND_TRANSPORT_MOC');

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "parentId" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "modulePermissions" "ModulePermission"[] DEFAULT ARRAY[]::"ModulePermission"[],
ADD COLUMN     "sessionVersion" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "gt_vehicle" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "callSign" TEXT NOT NULL,
    "vehicleType" "VehicleType",
    "defaultPhone" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gt_vehicle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gt_transport" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "vehicleId" TEXT,
    "callSign" TEXT,
    "phone" TEXT,
    "kind" TEXT NOT NULL,
    "lifecycle" TEXT NOT NULL,
    "status" INTEGER,
    "statusAt" TIMESTAMP(3),
    "dashGroup" TEXT NOT NULL,
    "emergencyOpen" BOOLEAN NOT NULL DEFAULT false,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "createdVia" TEXT NOT NULL,
    "createdById" TEXT,
    "state" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "gt_transport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gt_event" (
    "id" UUID NOT NULL,
    "seq" BIGSERIAL NOT NULL,
    "transportId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "occurredTz" TEXT,
    "submittedAt" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorKind" TEXT NOT NULL,
    "actorUserId" TEXT,
    "actorCredentialId" TEXT,
    "actorLabel" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "payloadHash" TEXT NOT NULL,

    CONSTRAINT "gt_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gt_ack" (
    "id" TEXT NOT NULL,
    "eventId" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gt_ack_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gt_access_link" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "transportId" UUID,
    "tokenHash" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "useCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "gt_access_link_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gt_crew_credential" (
    "id" TEXT NOT NULL,
    "transportId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "viaLinkId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3),

    CONSTRAINT "gt_crew_credential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gt_location" (
    "id" TEXT NOT NULL,
    "transportId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "accuracyM" DOUBLE PRECISION NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "requestId" TEXT,
    "consentId" TEXT,

    CONSTRAINT "gt_location_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gt_live_consent" (
    "id" TEXT NOT NULL,
    "transportId" UUID NOT NULL,
    "credentialId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "endReason" TEXT,

    CONSTRAINT "gt_live_consent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gt_location_request" (
    "id" TEXT NOT NULL,
    "transportId" UUID NOT NULL,
    "requestedById" TEXT NOT NULL,
    "requestedByName" TEXT NOT NULL,
    "reason" TEXT,
    "status" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "seenAt" TIMESTAMP(3),
    "respondedAt" TIMESTAMP(3),
    "fulfilledAt" TIMESTAMP(3),
    "visibleUntil" TIMESTAMP(3),
    "accuracyM" DOUBLE PRECISION,
    "failReason" TEXT,

    CONSTRAINT "gt_location_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gt_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "popupSeconds" INTEGER NOT NULL DEFAULT 60,
    "thresholds" JSONB NOT NULL DEFAULT '{}',
    "location" JSONB NOT NULL DEFAULT '{}',
    "externalChannelsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "patientDocsUrl" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,

    CONSTRAINT "gt_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gt_audit" (
    "id" BIGSERIAL NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorUserId" TEXT,
    "actorLabel" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "objectType" TEXT,
    "objectId" TEXT,
    "detail" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "gt_audit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "gt_vehicle_organizationId_callSign_key" ON "gt_vehicle"("organizationId", "callSign");

-- CreateIndex
CREATE UNIQUE INDEX "gt_transport_reference_key" ON "gt_transport"("reference");

-- CreateIndex
CREATE INDEX "gt_transport_lifecycle_idx" ON "gt_transport"("lifecycle");

-- CreateIndex
CREATE INDEX "gt_transport_caseId_idx" ON "gt_transport"("caseId");

-- CreateIndex
CREATE INDEX "gt_transport_organizationId_idx" ON "gt_transport"("organizationId");

-- CreateIndex
CREATE INDEX "gt_transport_closedAt_idx" ON "gt_transport"("closedAt");

-- CreateIndex
CREATE UNIQUE INDEX "gt_event_seq_key" ON "gt_event"("seq");

-- CreateIndex
CREATE INDEX "gt_event_transportId_occurredAt_idx" ON "gt_event"("transportId", "occurredAt");

-- CreateIndex
CREATE INDEX "gt_event_type_receivedAt_idx" ON "gt_event"("type", "receivedAt");

-- CreateIndex
CREATE INDEX "gt_ack_eventId_idx" ON "gt_ack"("eventId");

-- CreateIndex
CREATE UNIQUE INDEX "gt_ack_eventId_userId_key" ON "gt_ack"("eventId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "gt_access_link_tokenHash_key" ON "gt_access_link"("tokenHash");

-- CreateIndex
CREATE INDEX "gt_access_link_organizationId_idx" ON "gt_access_link"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "gt_crew_credential_tokenHash_key" ON "gt_crew_credential"("tokenHash");

-- CreateIndex
CREATE INDEX "gt_crew_credential_transportId_idx" ON "gt_crew_credential"("transportId");

-- CreateIndex
CREATE INDEX "gt_location_expiresAt_idx" ON "gt_location"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "gt_location_transportId_kind_key" ON "gt_location"("transportId", "kind");

-- CreateIndex
CREATE INDEX "gt_live_consent_transportId_idx" ON "gt_live_consent"("transportId");

-- CreateIndex
CREATE INDEX "gt_location_request_transportId_createdAt_idx" ON "gt_location_request"("transportId", "createdAt");

-- CreateIndex
CREATE INDEX "gt_audit_at_idx" ON "gt_audit"("at");

-- AddForeignKey
ALTER TABLE "Organization" ADD CONSTRAINT "Organization_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gt_vehicle" ADD CONSTRAINT "gt_vehicle_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gt_transport" ADD CONSTRAINT "gt_transport_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gt_transport" ADD CONSTRAINT "gt_transport_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "gt_vehicle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gt_event" ADD CONSTRAINT "gt_event_transportId_fkey" FOREIGN KEY ("transportId") REFERENCES "gt_transport"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gt_ack" ADD CONSTRAINT "gt_ack_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "gt_event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gt_access_link" ADD CONSTRAINT "gt_access_link_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gt_access_link" ADD CONSTRAINT "gt_access_link_transportId_fkey" FOREIGN KEY ("transportId") REFERENCES "gt_transport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gt_crew_credential" ADD CONSTRAINT "gt_crew_credential_transportId_fkey" FOREIGN KEY ("transportId") REFERENCES "gt_transport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gt_location" ADD CONSTRAINT "gt_location_transportId_fkey" FOREIGN KEY ("transportId") REFERENCES "gt_transport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gt_live_consent" ADD CONSTRAINT "gt_live_consent_transportId_fkey" FOREIGN KEY ("transportId") REFERENCES "gt_transport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gt_location_request" ADD CONSTRAINT "gt_location_request_transportId_fkey" FOREIGN KEY ("transportId") REFERENCES "gt_transport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Handgeschrieben: Referenznummern, append-only, Grundeinstellungen
-- ---------------------------------------------------------------------------
CREATE SEQUENCE gt_transport_ref_seq START 1;

CREATE OR REPLACE FUNCTION gt_forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Tabelle % ist append-only (%)', TG_TABLE_NAME, TG_OP;
END $$;

-- Ereignisse, Kenntnisnahmen und Audit sind unveränderlich. Korrekturen sind
-- eigene Ereignisse. Eine spätere, freigegebene Aufbewahrungsfrist wird über
-- eine eigene Migration/Wartungsfunktion umgesetzt (siehe LOESCHKONZEPT.md).
CREATE TRIGGER gt_event_append_only BEFORE UPDATE OR DELETE ON gt_event
  FOR EACH ROW EXECUTE FUNCTION gt_forbid_mutation();
CREATE TRIGGER gt_event_no_truncate BEFORE TRUNCATE ON gt_event
  FOR EACH STATEMENT EXECUTE FUNCTION gt_forbid_mutation();
CREATE TRIGGER gt_ack_append_only BEFORE UPDATE OR DELETE ON gt_ack
  FOR EACH ROW EXECUTE FUNCTION gt_forbid_mutation();
CREATE TRIGGER gt_audit_append_only BEFORE UPDATE OR DELETE ON gt_audit
  FOR EACH ROW EXECUTE FUNCTION gt_forbid_mutation();

-- Plausibilität auf Datenbankebene: Koordinatenbereiche, Ablaufzeit Pflicht
ALTER TABLE gt_location ADD CONSTRAINT gt_location_lat CHECK (lat BETWEEN -90 AND 90);
ALTER TABLE gt_location ADD CONSTRAINT gt_location_lng CHECK (lng BETWEEN -180 AND 180);
ALTER TABLE gt_location ADD CONSTRAINT gt_location_kind CHECK (kind IN ('LIVE','ONCE'));
ALTER TABLE gt_location ADD CONSTRAINT gt_location_expiry CHECK ("expiresAt" <= "receivedAt" + interval '25 hours');

INSERT INTO gt_settings (id, "updatedAt") VALUES (1, now()) ON CONFLICT DO NOTHING;
