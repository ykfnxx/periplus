---
title: Connect your agent
description: Create an account key in settings, configure your AI client, and verify the connection.
---

# Connect your agent

If you use an external AI client such as Claude Code, Codex, Cursor, or another remote MCP client, you can issue an account key so your agent can read, plan, or update your Periplus journeys.

## Step 1: Create an account key

1. Sign in to Periplus, open **Account settings** from the **Library** header, and select **External agents**.
2. Click **Create key** and give it a clear name (for example, “Work laptop”).
3. Choose a permission preset or click **Customize** to select specific permissions:
   - **Read journeys**: list accessible journeys, read entries, photos, and receipts, and call place/route lookup tools.
   - **Edit entries**: add or update entries, photos, and receipts within your owner/collaborator permissions (requires Read journeys).
   - **Upload photos**: stage image files for your journeys (requires Read journeys; attaching them to entries also requires Edit entries).
   - **New journey**: allow the agent to create a new private journey when you explicitly ask.
4. Choose an expiry period (30 days, 90 days default, or Never), then click **Generate key**.

> The full key is shown only once at creation. Copy and store it before closing the dialog. If you lose a key, delete it and create a new one.

## Step 2: Configure your client

After creating the key, the setup guide opens with three tabs:

- **Send to Agent**: copy the setup prompt for your agent, then paste the key only when it asks.
- **MCP config**: copy the standard remote MCP JSON configuration into your client’s private config (either referencing an environment variable or embedding the key).
- **HTTP / curl**: copy ready-to-run shell commands to verify identity and list tools.

## Step 3: Verify connection status

Keep the setup dialog open while connecting:

- As soon as your client completes its first authenticated request, the status updates from **Waiting for first connection** to **Connected** and shows starter prompts tailored to the key’s permissions.
- If the status does not change, click **Need help?** to review the checklist and copy a test command.
- You can delete any key from the **External agents** list at any time to disconnect it immediately.

See [External agents and keys](/en/docs/features/external-agents) for key rules and limits, or [MCP and tool reference](/en/docs/developers/mcp) for the full technical protocol.
