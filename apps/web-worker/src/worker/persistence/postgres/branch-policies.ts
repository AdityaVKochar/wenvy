import type { z } from "zod";
import { branchPolicyVersionSchema, type saveBranchPoliciesSchema } from "@wenvy/contracts";
import type { BranchPolicy, BranchRoleRule } from "@wenvy/domain";
import { AccessError, type Actor } from "./access.js";
import { requireRepository, type RepositoryScope } from "./repo-metadata-repository.js";

function defaultBranchPolicy(pattern: string, classification: BranchPolicy["classification"], approvals: number): BranchPolicy {
  const rules: BranchRoleRule[] = (["viewer", "editor", "admin", "owner"] as const).map(role => {
    const canManage = role === "admin" || role === "owner";
    return {
      role,
      canRead: true,
      canWrite: canManage || (role === "editor" && classification !== "production"),
      canMerge: canManage,
      canChangePolicy: canManage
    };
  });
  return {
    branchPattern: pattern,
    classification,
    isProtected: approvals > 0,
    allowForcePush: false,
    requireChangeApproval: approvals > 0,
    requiredApprovals: approvals,
    freezeWrites: false,
    rules
  };
}

const defaultPolicies = [
  defaultBranchPolicy("main", "development", 0),
  defaultBranchPolicy("dev", "development", 0),
  defaultBranchPolicy("staging", "preproduction", 1),
  defaultBranchPolicy("production", "production", 2)
];
type PolicyVersion = z.infer<typeof branchPolicyVersionSchema>;

async function currentVersion(actor: Actor, repoId: string): Promise<PolicyVersion> {
  const result = await actor.db.query<{ version: number; policies: unknown; created_at: Date }>(
    "SELECT version, policies, created_at FROM repository_branch_policy_versions WHERE repository_id=$1 ORDER BY version DESC LIMIT 1",
    [repoId]);
  const row = result.rows[0];
  if (!row) return branchPolicyVersionSchema.parse({ version: 0, policies: defaultPolicies, createdAt: null });
  return branchPolicyVersionSchema.parse({
    version: row.version, policies: row.policies, createdAt: row.created_at.toISOString()
  });
}

export async function listBranchPolicies(actor: Actor, scope: RepositoryScope) {
  await requireRepository(actor, scope, false);
  return currentVersion(actor, scope.repoId);
}

export async function saveBranchPolicies(actor: Actor, input: z.infer<typeof saveBranchPoliciesSchema>) {
  await requireRepository(actor, input, true);
  const current = await currentVersion(actor, input.repoId);
  if (current.version !== input.expectedVersion) throw new AccessError(409, "stale-policy-version");
  const version = current.version + 1;
  const result = await actor.db.query<{ created_at: Date }>(
    "INSERT INTO repository_branch_policy_versions(repository_id,version,policies,created_by) VALUES ($1,$2,$3,$4) RETURNING created_at",
    [input.repoId, version, JSON.stringify(input.policies), actor.userId]);
  return branchPolicyVersionSchema.parse({
    version, policies: input.policies, createdAt: result.rows[0]!.created_at.toISOString()
  });
}
