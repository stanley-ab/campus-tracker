# Campus Tracker portfolio demo

## Publish from Windows

1. Open the cloudflare-demo folder containing `publish.cmd`.
2. Install Node.js 24 LTS with npm if needed. Open `publish.cmd`. You can also use a terminal in this folder and run `npm.cmd install` followed by `npm.cmd run deploy`.
3. Sign in to Cloudflare in the browser, approve Wrangler's access, and return to the terminal. Use your Free plan. If asked to register a workers.dev subdomain, choose an available account name. Accept the initial database migration when prompted.
4. When the terminal prints the live address, open it. Use the base address that ends in `.workers.dev` in your portfolio. Choose a workspace first and use **Share workspace** when you want someone to see changes in that particular workspace.

The launcher uses the Worker name `campus-tracker-demo` and the database name `campus-tracker-demo-db`. It reuses that database on later publishes and applies pending migrations before deploying the Worker. If an unrelated project already uses either name in your account, choose distinct names in `wrangler.json` before publishing. If Wrangler asks which account to use and lists more than one, choose the one you want to own the demo. If your account choice is ambiguous in the terminal, set `$env:CLOUDFLARE_ACCOUNT_ID` to its account ID in PowerShell and run `npm.cmd run deploy` there.

A fresh deployment starts its own shared workspaces. Sample grades, applications, and interviews are included. The local Python project, its SQLite database, and the previously hosted demo are separate. A workspace expires after seven days. Open the base URL again to start another.

## Check the public link

Open the base URL in a private browser window. Choose **Placement coordinator** and check that Juniper Labs and Indigo Systems are both in the drive selector. Copy **Share workspace** into a second private tab and select the student role. Confirm the student portal shows registration **22BCE10307**. For a live check of sharing, reschedule one of Stanley's sample interviews as coordinator and refresh the student tab.

## Local preview

After installing the dependencies, run `npm.cmd run build` followed by `npm.cmd run dev` in this folder. The local D1 data is separate from your published database. The SQL migration is in `migrations/`, the browser files are in `public/`, and the Worker API is in `src/`. Wrangler builds the Worker with `node build.mjs`.

[Node.js downloads](https://nodejs.org/en/download) · [Workers Free plan](https://developers.cloudflare.com/workers/platform/pricing/) · [Cloudflare account dashboard](https://dash.cloudflare.com/)
