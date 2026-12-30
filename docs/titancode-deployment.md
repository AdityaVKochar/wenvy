# Deploy Wenvy for TitanCode

| App | Hostname | Cloudflare project |
| --- | --- | --- |
| API | `api.wenvy.titancode.xyz` | Worker `wenvy-titancode` |
| Dashboard | `dash.wenvy.titancode.xyz` | Pages `wenvy-titancode-dashboard` |
| Landing page | `wenvy.titancode.xyz` | Pages `wenvy-titancode-landing` |

Connect the `deploy/titancode` branch of the fork to all three projects.

## 1. Create PostgreSQL in Neon

1. In [Neon Console](https://console.neon.tech/), choose **New Project** and name it `wenvy-titancode`. Neon creates a default PostgreSQL database called `neondb`.
2. In Neon’s **SQL Editor**, select that project’s default database. Run each file in [migrations/postgres](../migrations/postgres) in filename order, from `0001-audit-events.sql` through `0008-cli-device-auth.sql`. Include the `0005a`, `0005b`, and `0007a` files. Stop at the first error.
3. In Neon, choose **Connect**, select the database and its role, and turn **Connection pooling** off. Copy the direct PostgreSQL connection string.
4. In Cloudflare, open **Hyperdrive → Create Configuration**. Name it `wenvy-db-titancode`, paste the Neon connection string, and disable query caching so reads after account and repository updates see current data. Copy the Hyperdrive configuration ID. Cloudflare keeps the database password in Hyperdrive. [Connect Neon to Hyperdrive](https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-database-providers/neon/) · [Hyperdrive caching](https://developers.cloudflare.com/hyperdrive/concepts/query-caching/)

## 2. Prepare DNS and Cloudflare resources

The API uses a Workers Custom Domain, which requires an active Cloudflare zone for `titancode.xyz` or a supported Cloudflare subdomain zone. Public DNS for `titancode.xyz` currently uses Vercel nameservers. For a standard Cloudflare full setup, first add `titancode.xyz` and copy and verify its existing DNS records before changing nameservers at the registrar. Cloudflare provisions an HTTPS certificate for the exact API hostname when the Worker deploys. [Cloudflare DNS setup](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/) · [Workers Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/#certificates)

The API and dashboard use individual hostnames under `*.wenvy.titancode.xyz`. Cloudflare Workers Custom Domains and Pages custom domains require exact hostnames. A wildcard DNS record is unnecessary for these three hosts. [Cloudflare wildcard DNS](https://developers.cloudflare.com/dns/manage-dns-records/reference/wildcard-dns-records/)

Create these resources in the same Cloudflare account as the Worker.

| Dashboard section | Resources |
| --- | --- |
| R2 object storage | `wenvy-blobs-titancode`, `wenvy-logs-titancode` |
| Workers KV | `wenvy-config-titancode`. Copy its namespace ID. |
| Queues | `wenvy-github-sync-titancode`, `wenvy-audit-titancode`, `wenvy-envelope-check-titancode`, `wenvy-email-titancode`, `wenvy-rotation-titancode` |

Wrangler attaches the queue consumers, provisions the Durable Objects, and registers the `wenvy-rotation-titancode` Workflow during deployment.

## 3. Deploy the API Worker

In **Workers & Pages → Create application → GitHub**, select `AdityaVKochar/wenvy` and configure Workers Builds. If you create the Worker first, use **Settings → Builds → Connect** to attach the fork. [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/)

| Setting | Value |
| --- | --- |
| Worker name | `wenvy-titancode` |
| Production branch | `deploy/titancode` |
| Root directory | Repository root (`/`) |
| Build command | `pnpm run worker:configure:titancode` |
| Deploy command | `pnpm run worker:deploy --config .wrangler-titancode.json --keep-vars` |
| Preview builds | Off for this deployment |

Add these under **Settings → Builds → Build variables and secrets** and run or retry the deployment.

| Variable | Value |
| --- | --- |
| `WENVY_HYPERDRIVE_ID` | The Hyperdrive configuration ID |
| `WENVY_KV_NAMESPACE_ID` | The KV namespace ID |

The build command generates `.wrangler-titancode.json` from the checked-in template and those two IDs. The database URL belongs in Hyperdrive.

For email sign-in, add `RESEND_API_KEY` as a secret and `LOGIN_FROM` as a verified sender under the Worker’s **Settings → Variables and Secrets**. Add `GITHUB_WEBHOOK_SECRET` there if you connect GitHub webhooks. Leave `LOCAL_MAIL_SINK` unset. [Worker runtime secrets](https://developers.cloudflare.com/workers/configuration/secrets/)

## 4. Deploy the web apps

Create two Git-connected projects under **Workers & Pages → Create application → Continue to Pages**. For both, select the fork and branch above, use the repository root, and set the build variables `NODE_VERSION=24` and `PNPM_VERSION=11.1.2`. [Cloudflare Pages Git integration](https://developers.cloudflare.com/pages/get-started/git-integration/) · [Pages build image](https://developers.cloudflare.com/pages/configuration/build-image/)

| Pages project | Build command | Build output | Custom domain |
| --- | --- | --- | --- |
| `wenvy-titancode-dashboard` | `pnpm run dashboard:build` | `apps/dashboard/dist` | `dash.wenvy.titancode.xyz` |
| `wenvy-titancode-landing` | `pnpm run landing:build` | `apps/landing/dist` | `wenvy.titancode.xyz` |

Attach each hostname in its Pages project under **Custom domains → Set up a custom domain**. The dashboard build defaults to the TitanCode API. Browser sign-in requires the exact dashboard hostname. [Pages custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/)

Open the [API health endpoint](https://api.wenvy.titancode.xyz/health), then request and redeem a link at the [dashboard](https://dash.wenvy.titancode.xyz). The sign-in exercises the email queue and PostgreSQL. For the published CLI, pass `--remote-url https://api.wenvy.titancode.xyz` to `wenvy init` and the device commands.
