import { z } from "zod";
import { organizationScope } from "./management.js";

const timestamp = z.iso.datetime({ offset: true });
const filterValue = z.string().trim().min(1).max(300);
const actorType = z.enum(["user", "service_account", "github_app", "system"]);
const result = z.enum(["success", "denied", "failed"]);

export const auditLedgerQuery = organizationScope.extend({
  from: timestamp.optional(),
  to: timestamp.optional(),
  actorType: actorType.optional(),
  actorId: filterValue.optional(),
  action: filterValue.optional(),
  targetType: filterValue.optional(),
  targetId: filterValue.optional(),
  result: result.optional(),
  limit: z.string().regex(/^(?:[1-9]\d?|100)$/u).optional(),
  beforeTime: timestamp.optional(),
  beforeId: z.uuid().optional()
}).refine(query => !!query.beforeTime === !!query.beforeId, "Supply both pagination cursor fields")
  .refine(query => !query.from || !query.to || Date.parse(query.from) <= Date.parse(query.to),
    "The start of the range must be on or before the end");

export const auditLedgerPage = z.strictObject({
  events: z.array(z.strictObject({
    id: z.uuid(),
    createdAt: timestamp,
    actorType,
    actorId: z.string().nullable(),
    action: z.string(),
    targetType: z.string(),
    targetId: z.string(),
    result
  })),
  next: z.strictObject({ beforeTime: timestamp, beforeId: z.uuid() }).nullable()
});
