---
title: External agents and keys
description: Create, scope, expire, and revoke account-level external agent keys and troubleshoot connection status.
---

# External agents and keys

Open **Account settings → External agents** from your **Library** header to issue and manage keys for external AI clients.

## Account-level permission model

- Each key is tied to your Periplus account and covers every journey you own or collaborate on, including journeys created or joined later.
- Keys always obey your live membership and authorship permissions: leaving a shared journey removes key access to it immediately, and disabling an account blocks all keys.
- External agent keys cannot manage accounts, create or revoke keys, send co-writing invitations, or publish/revoke share links.
- Issuing a key creates no journeys by itself.

## Permission presets and scopes

Choose one of three presets or click **Customize** to combine permissions:

| Permission | What it allows | Requirement |
| --- | --- | --- |
| Read journeys | List accessible journeys, read entries, photos, and receipts, and call place/route tools | None |
| Edit entries | Edit entries, photos, and receipts within owner/collaborator rules | Requires Read journeys |
| Upload photos | Stage images for attachment or receipt scanning | Requires Read journeys; attaching also requires Edit entries |
| New journey | Create a private journey only when you explicitly request it | None (can be granted alone) |

Presets map directly to these scopes: **Read only** grants Read journeys; **Read and write** grants Read journeys + Edit entries; **Full access** grants all four permissions.

## Expiry, limits, and revocation

- **Expiry**: choose **30 days**, **90 days** (default), or **Never**.
- **Active key limit**: up to **20 active keys** per account (a count indicator appears starting at 15). Delete an unused key before creating another when at the limit.
- **Shown only once**: the full secret is displayed only once upon creation. If lost, delete the key and create a replacement.
- **Deletion**: deleting a key revokes it permanently and disconnects any client using it immediately.

## Connection status and troubleshooting

Each row in the key list shows its live status dot:

- **Waiting**: the key has not authenticated yet; click the row to reopen setup instructions (with a placeholder key) and monitor for the first connection.
- **Connected**: at least one authenticated request has succeeded; subsequent last-used timestamps update at most once every five minutes.
- **Expired**: the key passed its expiry date and can no longer authenticate; delete it from the list to clean up.

If a client fails to connect, click **Need help?** inside the key dialog to review common checks and copy a self-test command. Developers integrating directly can continue to [MCP and tool reference](/en/docs/developers/mcp).
