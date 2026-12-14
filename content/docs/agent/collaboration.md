# Collaboration & Permissions (Agent Specification)

## Roles & Membership
- Journey roles: `OWNER` (journey creator) and `MEMBER` (invited collaborator).
- Invitation endpoints (browser user session, OWNER or admin only; FORBIDDEN to agent API keys):
  - `GET /api/journeys/{id}/members`
  - `GET / POST /api/journeys/{id}/invitations` (generates 32-byte base64url token, SHA-256 hashed in DB, valid 7 days, join URL `/join/{token}`)
  - `DELETE /api/journeys/{id}/invitations/{invitationId}` (revokes invitation immediately; existing members keep access)
  - `GET /api/journey-invitations/{token}` and `POST /api/journey-invitations/{token}/accept`
- Unregistered recipients can register directly via the invitation link without a separate site invite code and join immediately.

## Edit & Delete Permission Matrix (`modules/data/journeys/journey-permissions.ts`)
- `isJourneyManager`: `ownerId === context.userId` (plus server admin under browser session; **NOT** elevated under external agent keys, which strictly downgrade admin accounts to normal OWNER/MEMBER rules).
- `canEdit(item)`: `manager || item.source.userId === context.userId`.
- `canRemoveEvent(event)`: `canEdit(event) && event.photos.every(canEdit) && event.receipts.every(canEdit)`.
  - A collaborator CANNOT delete even their own event if another member has attached photos or receipts to it.
- Owner-only operations:
  - Updating journey metadata (`journey.update`, `journey.finish`) and visibility (`PRIVATE` / `PUBLIC`)
  - Revision revert (`journey.revert` / `periplus_revert_revision`)
  - Managing invitations and share links
- Collaborators (`MEMBER`) CAN:
  - Read all events, photos, and receipts in the journey
  - Add new events, and attach their own photos or receipts to any event
  - Edit or remove their own events (when free of others' attachments), photos, and receipts

## Asset & Draft Isolation
- Unattached uploads, private library photos, and local drafts remain strictly isolated to their uploader's account and are never visible to other collaborators.
- Leaving a shared journey immediately revokes access for both the user session and all of that user's external agent API keys.
