// @vitest-environment node
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { Client } from "pg"
import { afterEach, beforeEach, describe, it, expect } from "vitest"
import { periplusServerConfig } from "@/config/periplus.server"
import { journeyFixture } from "@/tests/fixtures/journey"
const sql = readFileSync(
  "prisma/migrations/20261023000000_postgresql_baseline/migration.sql",
  "utf8"
)
let client: Client, schema: string
beforeEach(async () => {
  schema = `flat_${randomUUID().replaceAll("-", "")}`
  client = new Client({ connectionString: periplusServerConfig.database.url })
  await client.connect()
  await client.query(`CREATE SCHEMA "${schema}"`)
  await client.query(`SET search_path TO "${schema}"`)
  await client.query(sql)
  await client.query(
    `INSERT INTO "user"("id","name","email","updatedAt") VALUES ('owner','Owner','owner@example.test',now())`
  )
}, 30000)
afterEach(async () => {
  if (client) {
    await client.query("ROLLBACK")
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)
    await client.end()
  }
})
async function saved(agentGrantId: string | null = null) {
  const journey = journeyFixture()
  await client.query("BEGIN")
  await client.query(
    `INSERT INTO "Journey"("id","ownerId","title","snapshotJson","updatedAt") VALUES ($1,$2,$3,$4,now())`,
    [journey.id, journey.ownerId, journey.title, JSON.stringify(journey)]
  )
  await client.query(
    `INSERT INTO "JourneyRevision"("id","journeyId","revision","operation","snapshotJson","patchJson","inversePatchJson","actorUserId","idempotencyKey","agentGrantId") VALUES ('rev','journey',1,'create',$1,'[]','[]','owner','create',$2)`,
    [JSON.stringify(journey), agentGrantId]
  )
  await client.query("COMMIT")
  return journey
}
describe("fresh PostgreSQL single-event baseline", () => {
  it("backfills the generated directory and map projection for existing snapshots", async () => {
    const journey = await saved()
    await client.query(
      readFileSync(
        "prisma/migrations/20261210000003_journey_summary/migration.sql",
        "utf8"
      )
    )
    const projection = async () =>
      (
        await client.query('SELECT "summaryJson" FROM "Journey" WHERE id=$1', [
          journey.id,
        ])
      ).rows[0].summaryJson
    expect(await projection()).toMatchObject({
      summary: { id: journey.id, eventCount: 0, photoCount: 0 },
      photos: [],
      coverAssetId: null,
    })
    await client.query("BEGIN")
    const location = {
      name: "Harbour",
      coordinates: { lng: 1, lat: 1, coordinateSystem: "WGS84" },
    }
    const snapshot = {
      ...journey,
      title: "Updated",
      events: [
        {
          id: "one",
          title: "",
          date: "2026-12-10",
          location,
          photos: [
            { assetId: "scene", location: null },
            { assetId: "cover", isCover: true, location: null },
          ],
        },
        { id: "undated", date: "", photos: [] },
      ],
    }
    await client.query(
      'UPDATE "Journey" SET title=$1,"snapshotJson"=$2 WHERE id=$3',
      [snapshot.title, JSON.stringify(snapshot), journey.id]
    )
    expect(await projection()).toMatchObject({
      summary: {
        title: "Updated",
        eventCount: 2,
        photoCount: 2,
        startDate: "2026-12-10",
        endDate: "2026-12-10",
      },
      coverAssetId: "cover",
      photos: [
        { assetId: "scene", eventTitle: "Harbour", location },
        { assetId: "cover", location },
      ],
    })
    await client.query("ROLLBACK")
    expect((await projection()).summary.title).toBe(journey.title)
  })

  it("adds planning options without changing existing assistant messages", async () => {
    await saved()
    await client.query(
      `INSERT INTO "PlanningSession"("id","journeyId","userId","updatedAt") VALUES ('planning','journey','owner',now())`
    )
    await client.query(
      `INSERT INTO "PlanningMessage"("id","sessionId","role","content","toolCallsJson","appliedRevision") VALUES ('assistant','planning','assistant','Saved.','[]',1)`
    )
    const before = await client.query('SELECT * FROM "PlanningMessage"')
    await client.query(
      readFileSync(
        "prisma/migrations/20261210000000_planning_ui_options/migration.sql",
        "utf8"
      )
    )
    const after = await client.query('SELECT * FROM "PlanningMessage"')
    expect(after.rows).toEqual([{ ...before.rows[0], uiOptionsJson: null }])
  })

  it("upgrades existing Journey grants and permits separate creation grants", async () => {
    await saved()
    await client.query(
      `INSERT INTO "AgentGrant"("id","userId","clientId","journeyId","authorizationKey","scopes","expiresAt")
       VALUES ('existing','owner','client','journey','existing-key',ARRAY['journey:read'],now()+interval '30 days')`
    )
    const before = (
      await client.query('SELECT * FROM "AgentGrant" WHERE id = $1', [
        "existing",
      ])
    ).rows[0]
    expect(
      (
        await client.query(
          "SELECT is_nullable FROM information_schema.columns WHERE table_schema=$1 AND table_name='AgentGrant' AND column_name='journeyId'",
          [schema]
        )
      ).rows[0].is_nullable
    ).toBe("NO")
    await client.query(
      readFileSync(
        "prisma/migrations/20261207000000_agent_creation_grants/migration.sql",
        "utf8"
      )
    )
    expect(
      (
        await client.query('SELECT * FROM "AgentGrant" WHERE id = $1', [
          "existing",
        ])
      ).rows[0]
    ).toEqual(before)
    await client.query(
      `INSERT INTO "AgentGrant"("id","userId","clientId","journeyId","authorizationKey","scopes","expiresAt")
       VALUES ('creation','owner','client',NULL,'creation-key',ARRAY['journey:create'],now()+interval '30 days')`
    )
    expect(
      (await client.query('SELECT count(*)::int AS count FROM "Journey"'))
        .rows[0].count
    ).toBe(1)
  })

  it("archives both historical grant types without rewriting revision or asset attribution", async () => {
    await client.query(
      readFileSync(
        "prisma/migrations/20261207000000_agent_creation_grants/migration.sql",
        "utf8"
      )
    )
    await client.query(`INSERT INTO "OauthClient"(id,"clientId",name) VALUES ('old','client','Travel bot');
      INSERT INTO "AgentGrant"(id,"userId","clientId","authorizationKey",scopes,"expiresAt")
      VALUES ('creator','owner','client','create',ARRAY['journey:create'],now())`)
    await saved("creator")
    await client.query(`INSERT INTO "AgentGrant"(id,"userId","clientId","journeyId","authorizationKey",scopes,"expiresAt","revokedAt")
      VALUES ('writer','owner','missing','journey','write',ARRAY['journey:write'],now(),'2026-01-01');
      INSERT INTO "Asset"(id,"ownerId",kind,"storageKey","mimeType","sizeBytes",checksum,"agentGrantId")
      VALUES ('photo','owner','IMAGE','photo','image/png',1,'a','writer')`)
    const before = await client.query('SELECT * FROM "JourneyRevision"')
    await client.query(
      readFileSync(
        "prisma/migrations/20261212000000_agent_api_keys_replace_oauth/migration.sql",
        "utf8"
      )
    )
    expect(
      (await client.query('SELECT * FROM "JourneyRevision"')).rows
    ).toEqual(before.rows)
    const grants = await client.query(
      `SELECT id,name,"revokedAt","keyPrefix","keyHmac" FROM "AgentGrant" ORDER BY id`
    )
    expect(grants.rows).toEqual([
      {
        id: "creator",
        name: "Travel bot",
        revokedAt: expect.any(Date),
        keyPrefix: null,
        keyHmac: null,
      },
      {
        id: "writer",
        name: "missing",
        revokedAt: new Date("2026-01-01T00:00:00"),
        keyPrefix: null,
        keyHmac: null,
      },
    ])
    for (const id of ["writer", "creator"])
      await expect(
        client.query('DELETE FROM "AgentGrant" WHERE id=$1', [id])
      ).rejects.toThrow(/foreign key/)
    expect(
      (
        await client.query(
          "SELECT table_name FROM information_schema.tables WHERE table_schema=$1 AND table_name LIKE 'Oauth%'",
          [schema]
        )
      ).rowCount
    ).toBe(0)
    await expect(
      client.query(
        `INSERT INTO "AgentGrant"(id,"userId",name,scopes) VALUES ('bad','owner','bad',ARRAY['journey:read'])`
      )
    ).rejects.toThrow("agent_grant_active_key_check")
  })
  it("has no old container, graph link or type detail tables", async () => {
    const rows = (
      await client.query(
        "SELECT table_name FROM information_schema.tables WHERE table_schema=$1",
        [schema]
      )
    ).rows.map((row) => row.table_name)
    expect(rows).toContain("JourneyEvent")
    for (const table of [
      "SectionEventDetail",
      "JourneyEventLink",
      "JourneyEventReplacement",
      "JourneyBranchSelection",
      "VisitEventDetail",
      "WorkspaceSession",
      "WorkspaceRevision",
      "WorkspaceAgentRun",
      "WorkspaceMessage",
    ])
      expect(rows).not.toContain(table)
  })
  it("requires the head to reference a real immutable revision", async () => {
    await saved()
    await expect(
      client.query(
        `UPDATE "JourneyRevision" SET "operation"='rewrite' WHERE "id"='rev'`
      )
    ).rejects.toThrow("immutable")
    await expect(
      client.query(`DELETE FROM "JourneyRevision" WHERE "id"='rev'`)
    ).rejects.toThrow("immutable")
  })
  it("rejects contradictory snapshot identities", async () => {
    await expect(
      client.query(
        `INSERT INTO "Journey"("id","ownerId","title","snapshotJson","updatedAt") VALUES ('wrong','owner','title',$1,now())`,
        [JSON.stringify(journeyFixture())]
      )
    ).rejects.toThrow()
  })
  it("requires active indexes to match canonical event order and source", async () => {
    await saved()
    await expect(
      client.query(
        `INSERT INTO "JourneyEvent"("id","journeyId","rank","sourceUserId") VALUES ('forged','journey',0,'owner')`
      )
    ).rejects.toThrow("canonical")
  })
  it("rejects incomplete actor references", async () => {
    const journey = journeyFixture()
    await client.query("BEGIN")
    await client.query(
      `INSERT INTO "Journey"("id","ownerId","title","snapshotJson","updatedAt") VALUES ('journey','owner','title',$1,now())`,
      [JSON.stringify(journey)]
    )
    await expect(
      client.query(
        `INSERT INTO "JourneyRevision"("id","journeyId","revision","operation","snapshotJson","patchJson","inversePatchJson","idempotencyKey") VALUES ('bad','journey',1,'create',$1,'[]','[]','key')`,
        [JSON.stringify(journey)]
      )
    ).rejects.toThrow()
  })
})
