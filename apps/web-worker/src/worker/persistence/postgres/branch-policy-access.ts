import type { Client } from "pg";
import { branchPolicySetSchema } from "@wenvy/contracts";
import { evaluateBranchAccess, resolveBranchPolicy, type BranchPolicy, type DataRole } from "@wenvy/domain";

export interface StoredBranchPolicy {
  version: number;
  policies: readonly BranchPolicy[];
}

export function storedBranchPolicy(version: number | null | undefined, policies: unknown): StoredBranchPolicy {
  return version == null ? { version: 0, policies: [] } : { version, policies: branchPolicySetSchema.parse(policies) };
}

export async function loadBranchPolicy(db: Client, repoId: string): Promise<StoredBranchPolicy> {
  const result = await db.query<{ version: number; policies: unknown }>(
    "SELECT version, policies FROM repository_branch_policy_versions WHERE repository_id=$1 ORDER BY version DESC LIMIT 1",
    [repoId]);
  const row = result.rows[0];
  return storedBranchPolicy(row?.version, row?.policies);
}

export function branchPolicyAccess(policy: StoredBranchPolicy, role: DataRole, branch: string, operation: "read" | "write") {
  if (policy.version === 0) return { allowed: true, reason: "no-saved-policy", version: 0, pattern: null };
  if (!resolveBranchPolicy(branch, policy.policies)) {
    return { allowed: false, reason: "no-matching-policy", version: policy.version, pattern: null };
  }
  const result = evaluateBranchAccess({ role, branchName: branch, operation, policies: policy.policies });
  return {
    allowed: result.allowed, reason: result.reason, version: policy.version,
    pattern: result.matchedPolicy?.branchPattern ?? null
  };
}
