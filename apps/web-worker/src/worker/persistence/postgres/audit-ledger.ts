import type { auditLedgerPage, auditLedgerQuery } from "@wenvy/contracts";
import type { z } from "zod";
import { requireRole, type Actor } from "./access.js";

type Page = z.infer<typeof auditLedgerPage>;

export async function readAuditLedger(actor: Actor, input: z.infer<typeof auditLedgerQuery>): Promise<Page> {
  await requireRole(actor, input, "admin");
  const limit = Number(input.limit ?? 50);
  const { rows } = await actor.db.query<Page["events"][number]>(
    `SELECT id, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt",
       actor_type AS "actorType", COALESCE(actor_user_id::text, actor_service_account_id) AS "actorId",
       action, target_type AS "targetType", target_id AS "targetId", result
     FROM audit_events
     WHERE organization_id=$1
       AND ($2::timestamptz IS NULL OR created_at >= $2)
       AND ($3::timestamptz IS NULL OR created_at <= $3)
       AND ($4::text IS NULL OR actor_type=$4)
       AND ($5::text IS NULL OR COALESCE(actor_user_id::text, actor_service_account_id)=$5)
       AND ($6::text IS NULL OR action=$6)
       AND ($7::text IS NULL OR target_type=$7)
       AND ($8::text IS NULL OR target_id=$8)
       AND ($9::text IS NULL OR result=$9)
       AND ($10::timestamptz IS NULL OR (created_at, id) < ($10, $11::uuid))
     ORDER BY created_at DESC, id DESC LIMIT $12`,
    [input.organizationId, input.from, input.to, input.actorType, input.actorId,
      input.action, input.targetType, input.targetId, input.result, input.beforeTime, input.beforeId, limit + 1]
  );
  const events = rows.slice(0, limit);
  const last = events.at(-1);
  return { events, next: rows.length > limit && last ? { beforeTime: last.createdAt, beforeId: last.id } : null };
}
