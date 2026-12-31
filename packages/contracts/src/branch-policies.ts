import { z } from "zod";
import { dataRoleSchema } from "./http-contracts.js";
import { branchPattern, repositoryScope } from "./management.js";

const ruleSchema = z.strictObject({
  role: dataRoleSchema.exclude(["none"]),
  canRead: z.boolean(),
  canWrite: z.boolean(),
  canMerge: z.boolean(),
  canChangePolicy: z.boolean()
});
const policySchema = z.strictObject({
  branchPattern,
  classification: z.enum(["development", "preproduction", "production"]),
  isProtected: z.boolean(),
  allowForcePush: z.boolean(),
  requireChangeApproval: z.boolean(),
  requiredApprovals: z.number().int().min(0).max(10),
  freezeWrites: z.boolean(),
  rules: z.array(ruleSchema).max(4)
}).refine(policy => policy.requireChangeApproval === (policy.requiredApprovals > 0),
  { path: ["requiredApprovals"], message: "Approval count must match the approval requirement" })
  .refine(policy => new Set(policy.rules.map(rule => rule.role)).size === policy.rules.length,
    { path: ["rules"], message: "Each role can appear only once per policy" });
export const branchPolicySetSchema = z.array(policySchema).max(100)
  .refine(policies => new Set(policies.map(policy => policy.branchPattern)).size === policies.length,
    "Each branch pattern can appear only once");
const version = z.number().int().nonnegative().max(2_147_483_647);
export const saveBranchPoliciesSchema = repositoryScope.extend({
  expectedVersion: version.max(2_147_483_646),
  policies: branchPolicySetSchema
});
export const branchPolicyVersionSchema = z.strictObject({
  version,
  policies: branchPolicySetSchema,
  createdAt: z.string().datetime().nullable()
});
