BEGIN;
ALTER TABLE "AgentGrant"
  ADD COLUMN "name" TEXT,
  ADD COLUMN "keyPrefix" TEXT,
  ADD COLUMN "keyHmac" TEXT,
  ADD COLUMN "replacedByGrantId" TEXT,
  ALTER COLUMN "expiresAt" DROP NOT NULL;

-- Keep the original grant IDs referenced by immutable revisions and assets.
UPDATE "AgentGrant" g SET
  "name" = COALESCE((SELECT NULLIF(c."name", '') FROM "OauthClient" c
                     WHERE c."clientId" = g."clientId"), NULLIF(g."clientId", ''), 'Legacy OAuth'),
  "revokedAt" = COALESCE(g."revokedAt", CURRENT_TIMESTAMP);

ALTER TABLE "AgentGrant"
  ALTER COLUMN "name" SET NOT NULL,
  DROP COLUMN "clientId",
  DROP COLUMN "journeyId",
  DROP COLUMN "authorizationKey",
  ADD CONSTRAINT "agent_grant_active_key_check" CHECK (
    "revokedAt" IS NOT NULL OR ("keyPrefix" IS NOT NULL AND "keyHmac" IS NOT NULL)
  );

DROP TABLE "OauthClientResource", "OauthAccessToken", "OauthRefreshToken",
  "OauthConsent", "OauthClientAssertion", "OauthResource", "OauthClient";

CREATE INDEX "idx_agent_grant_key_prefix_active" ON "AgentGrant" ("keyPrefix")
  WHERE "keyPrefix" IS NOT NULL AND "revokedAt" IS NULL;
CREATE INDEX "AgentGrant_userId_createdAt_idx" ON "AgentGrant" ("userId", "createdAt" DESC);
COMMIT;
