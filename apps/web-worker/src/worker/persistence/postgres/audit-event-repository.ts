import { z } from "zod";
import { Client } from "pg";
import type { AuditEventMessage, WorkerEnv } from "../../worker-env.js";

export type StoredAuditActorType = "user" | "service_account" | "github_app" | "system";

export interface AuditEventRecord {
  readonly id: string;
  readonly queueDeliveryId: string;
  readonly organizationId: string | null;
  readonly actorUserId: string | null;
  readonly actorServiceAccountId: string | null;
  readonly actorType: StoredAuditActorType;
  readonly action: string;
  readonly targetType: string;
  readonly targetId: string;
  readonly result: "success" | "denied" | "failed";
  readonly ipAddress: string | null;
  readonly userAgent: string | null;
  readonly metadata: Readonly<Record<string, unknown>>;
  readonly createdAt: string;
}

export interface AuditEventRepository {
  appendMany(events: readonly AuditEventRecord[]): Promise<void>;
}

export class PostgresAuditEventRepository implements AuditEventRepository {
  constructor(private readonly connectionString: string) {}

  async appendMany(events: readonly AuditEventRecord[]): Promise<void> {
    if (events.length === 0) {
      return;
    }

    const client = new Client({ connectionString: this.connectionString });
    await client.connect();
    try {
      await client.query("BEGIN");
      for (const event of events) {
        await client.query(insertAuditEventSql, auditEventValues(event));
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      await client.end();
    }
  }
}

export function createAuditEventRepository(env: WorkerEnv): AuditEventRepository {
  return new PostgresAuditEventRepository(env.WENVY_DB.connectionString);
}

export function auditEventRecordFromMessage(message: AuditEventMessage, queueDeliveryId: string): AuditEventRecord {
  return {
    id: crypto.randomUUID(),
    queueDeliveryId,
    organizationId: message.organizationId ?? null,
    actorUserId: message.actorUserId ?? null,
    actorServiceAccountId: message.actorServiceAccountId ?? null,
    actorType: normalizeActorType(message.actorType),
    action: message.action,
    targetType: message.targetType,
    targetId: message.targetId,
    result: message.result,
    ipAddress: message.ipAddress ?? null,
    userAgent: message.userAgent ?? null,
    metadata: safeAuditMetadata(message.metadata),
    createdAt: message.occurredAt
  };
}

const identifier = z.string().min(1).max(300).regex(/^[A-Za-z0-9_.:/*-]+$/u);
const uuid = z.string().regex(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iu);
const auditMessageSchema = z.object({
  action: identifier,
  actorType: z.enum(["user", "service-account", "github-app", "system"]),
  result: z.enum(["success", "denied", "failed"]),
  targetType: identifier,
  targetId: identifier,
  occurredAt: z.string().datetime({ offset: true }),
  organizationId: uuid.optional(),
  actorUserId: uuid.optional(),
  actorServiceAccountId: identifier.optional(),
  ipAddress: z.union([z.ipv4(), z.ipv6()]).optional(),
  userAgent: z.string().max(512).optional(),
  metadata: z.record(z.string(), z.unknown()).optional()
}).refine(message => (message.actorType !== "user" || !!message.actorUserId) &&
  (message.actorType !== "service-account" || !!message.actorServiceAccountId));

export function isAuditEventMessage(value: unknown): value is AuditEventMessage {
  return auditMessageSchema.safeParse(value).success;
}

const metadataSchema = z.object({
  repoId: identifier.optional(),
  branch: identifier.optional(),
  commit: identifier.optional(),
  headCommit: identifier.nullable().optional(),
  deviceId: uuid.optional(),
  reason: identifier.optional(),
  policyReason: identifier.optional(),
  policyPattern: identifier.nullable().optional(),
  policyVersion: z.number().int().nonnegative().optional(),
  repoKeyVersion: z.number().int().positive().optional()
}).partial();

function safeAuditMetadata(metadata: AuditEventMessage["metadata"]) {
  const clean: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(metadataSchema.shape)) {
    const parsed = schema.safeParse(metadata?.[key]);
    if (parsed.success && parsed.data !== undefined) clean[key] = parsed.data;
  }
  return clean;
}

export function normalizeActorType(actorType: AuditEventMessage["actorType"]): StoredAuditActorType {
  switch (actorType) {
    case "service-account":
      return "service_account";
    case "github-app":
      return "github_app";
    case "system":
    case "user":
      return actorType;
  }
}

const insertAuditEventSql = `
INSERT INTO audit_events (
  id,
  organization_id,
  actor_user_id,
  actor_service_account_id,
  actor_type,
  action,
  target_type,
  target_id,
  result,
  ip_address,
  user_agent,
  metadata,
  created_at,
  queue_delivery_id
) VALUES (
  $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, $14
)
ON CONFLICT (queue_delivery_id) DO NOTHING
`;

function auditEventValues(event: AuditEventRecord): unknown[] {
  return [
    event.id,
    event.organizationId,
    event.actorUserId,
    event.actorServiceAccountId,
    event.actorType,
    event.action,
    event.targetType,
    event.targetId,
    event.result,
    event.ipAddress,
    event.userAgent,
    JSON.stringify(event.metadata),
    event.createdAt,
    event.queueDeliveryId
  ];
}
