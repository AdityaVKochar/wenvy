import { dashboardApiBaseUrl } from "./api-client";

export class ManagementRequestError extends Error {
  constructor(readonly status: number) {
    super(status === 401 ? "Sign in under Account to continue." :
      status === 403 ? "You do not have access to this organization." :
        status === 409 ? "This resource changed or is inactive. Refresh and try again." :
          status === 400 ? "Check the values and try again." : "The request failed. Try again.");
  }
}

export async function managementRequest<T>(path: string, options: {
  query?: Record<string, string>;
  body?: object;
  signal?: AbortSignal;
} = {}): Promise<T> {
  const query = options.query ? "?" + new URLSearchParams(options.query) : "";
  const response = await fetch(dashboardApiBaseUrl() + "/v1/manage/" + path + query, {
    credentials: "include",
    cache: "no-store",
    ...(options.signal && { signal: options.signal }),
    ...(options.body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(options.body) })
  });
  if (!response.ok) throw new ManagementRequestError(response.status);
  return response.json() as Promise<T>;
}

export interface Organization {
  id: string;
  name: string;
  role: "owner" | "admin" | "member";
}

export async function loadAdminOrganizations(signal: AbortSignal) {
  const { organizations } = await managementRequest<{ organizations: Organization[] }>("organizations", { signal });
  return organizations.filter(org => org.role === "owner" || org.role === "admin");
}

export function requestMessage(error: unknown) {
  return error instanceof ManagementRequestError ? error.message : "Could not reach the API. Try again.";
}
