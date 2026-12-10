import { createHash } from "node:crypto"
import {
  McpServer,
  createMcpHandler,
  requireScopes,
  fromJsonSchema,
  type Tool,
  type JsonSchemaType,
  type ToolCallback,
  type CallToolResult,
} from "@modelcontextprotocol/server"
import { z } from "zod"
import { targetDateTimeSchema } from "@/modules/domain/contracts/common"
import {
  journeyCommandSchema,
  journeyBatchOperationSchema,
  journeyCreateSchema,
  receiptExtractionSchema,
  journeyEventSchema,
  eventInputSchema,
  eventDateSchema,
  EVENT_CATEGORIES,
  eventStageSchema,
  type JourneyCommand,
  type JourneyEvent,
  type JourneySnapshot,
} from "@/modules/domain/contracts"
import {
  createRecordingJourney,
  getRecordingJourney,
  mutateRecordingJourney,
  RecordingNotFoundError,
} from "@/modules/data/journeys/recording-service"
import {
  getJourneyRevisionSnapshot,
  JourneyInputError,
  RecordedEventProtectedError,
  JourneyRevisionConflictError,
  JourneyIdempotencyConflictError,
} from "@/modules/data/journeys/journey-repository"
import {
  PermissionDeniedError,
  type AuthContext,
} from "@/modules/auth/server/context"
import { getAgentPhoto } from "./photos"
import { assetOperator } from "@/modules/data/assets/object-storage"
import {
  AssetInputError,
  AssetStorageError,
} from "@/modules/data/assets/asset-contract"
import {
  extractReceipt,
  ReceiptOcrError,
} from "@/modules/data/receipts/receipt-extraction"
import { AgentAuthorizationError } from "../contracts"
import {
  presentOptionsInputSchema,
  presentOptionsOutputSchema,
  type PlanningOptionAdoption,
} from "../planning-contracts"
import { type AgentIdentity } from "./access"
import { agentResource } from "./oauth"

import {
  placeInput,
  placeOutput,
  searchPlace,
  routeInput,
  routeOutput,
  planRoute,
  planRouteMatrix,
  matrixInput,
  matrixOutput,
  trainInput,
  trainOutput,
  searchTrains,
  flightInput,
  flightOutput,
  searchFlights,
} from "./travel-tools"

const id = z.string().min(1).max(200)
const readInput = z.object({ journeyId: id }).strict()
const agentEventInput = eventInputSchema
const photoSchema = z
  .object(journeyEventSchema.shape.photos.element.shape)
  .omit({ url: true })
const eventSchema = z.object(journeyEventSchema.shape).extend({
  photos: z.array(photoSchema),
  receipts: z.array(
    journeyEventSchema.shape.receipts.element.omit({ url: true })
  ),
})
const indexSchema = z.object({
  id,
  title: z.string(),
  category: z.enum(EVENT_CATEGORIES),
  stage: eventStageSchema,
  date: eventDateSchema,
  canEdit: z.boolean(),
  canRemove: z.boolean(),
  photoCount: z.number(),
})
const metadataSchema = z.object({
  id,
  title: z.string(),
  description: z.string(),
  status: z.enum(["DRAFT", "ACTIVE", "COMPLETED"]),
  planBaselineRevision: z.number().int().positive().nullable(),
  revision: z.number(),
})
const writeOutput = z.object({
  journeyId: id,
  revision: z.number(),
  replayed: z.boolean(),
  refMap: z.record(z.string(), id).optional(),
  event: eventSchema.optional(),
  eventIndex: z.array(indexSchema),
  journey: metadataSchema,
})
const errorSchema = z.object({
  code: z.string(),
  message: z.string(),
  issues: z
    .array(z.object({ path: z.string(), message: z.string() }))
    .optional(),
})

function eventProjection(event: JourneyEvent) {
  const { receipts, photos, ...fields } = event
  return {
    ...fields,
    receipts: receipts.map(({ url, ...receipt }) => {
      void url
      return receipt
    }),
    photos: photos.map(({ url, ...photo }) => {
      void url
      return photo
    }),
  }
}
function eventIndex(journey: JourneySnapshot) {
  return journey.events.map((event) => ({
    id: event.id,
    title: event.title,
    category: event.category,
    stage: event.stage,
    date: event.date,
    canEdit: event.canEdit,
    canRemove: event.canRemove,
    photoCount: event.photos.length,
  }))
}
function metadata(journey: JourneySnapshot) {
  return {
    id: journey.id,
    title: journey.title,
    description: journey.description,
    status: journey.status,
    planBaselineRevision: journey.planBaselineRevision,
    revision: journey.revision,
  }
}
export function toolError(error: unknown) {
  if (error instanceof RecordedEventProtectedError)
    return { code: "RECORDED_EVENT_PROTECTED", message: error.message }
  if (error instanceof JourneyRevisionConflictError)
    return { code: "REVISION_CONFLICT", message: error.message }
  if (error instanceof JourneyIdempotencyConflictError)
    return { code: "IDEMPOTENCY_CONFLICT", message: error.message }
  if (error instanceof RecordingNotFoundError)
    return { code: "NOT_FOUND", message: error.message }
  if (
    error instanceof PermissionDeniedError ||
    error instanceof AgentAuthorizationError
  )
    return { code: "FORBIDDEN", message: error.message }
  if (error instanceof ReceiptOcrError)
    return { code: error.code, message: error.message }
  if (error instanceof AssetStorageError)
    return { code: "STORAGE_UNAVAILABLE", message: error.message }
  if (error instanceof JourneyInputError || error instanceof AssetInputError)
    return { code: "INVALID_INPUT", message: error.message }
  if (error instanceof z.ZodError)
    return {
      code: "INVALID_INPUT",
      message: "Invalid event content",
      issues: error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    }
  console.error("Agent tool failed", error)
  throw new Error("The operation failed on the server")
}

export interface PlanningTool {
  name: string
  description: string
  inputSchema: z.ZodObject
  outputSchema: z.ZodType
  write: boolean
  execute: (
    input: unknown,
    signal?: AbortSignal
  ) => Promise<Record<string, unknown>>
}

export function createPlanningTools(
  context: AuthContext,
  journeyId: string,
  namespace: string,
  optionAdoption?: PlanningOptionAdoption & {
    priorAppliedRevision?: number
    expectedSelectionVersion?: number
  }
) {
  const tools: PlanningTool[] = []
  let replacedBase = false
  let firstWriteParentRevision: number | null = null
  let lastWrittenRevision: number | null = null
  let currentSelectionVersion = optionAdoption?.expectedSelectionVersion
  let contiguousWrites = true
  let totalAddedStops = 0
  function add<I extends z.ZodObject, O extends z.ZodType>(
    name: string,
    description: string,
    inputSchema: I,
    outputSchema: O,
    action: (input: z.output<I>, signal?: AbortSignal) => Promise<z.output<O>>,
    write = false
  ) {
    tools.push({
      name,
      description,
      inputSchema,
      outputSchema,
      write,
      async execute(input, signal) {
        signal?.throwIfAborted()
        return (await action(inputSchema.parse(input), signal)) as Record<
          string,
          unknown
        >
      },
    })
  }
  async function read(id: string) {
    if (id !== journeyId) throw new RecordingNotFoundError()
    const current = await getRecordingJourney(context, id)
    if (
      !replacedBase &&
      optionAdoption?.revertToRevision !== undefined &&
      current.revision === optionAdoption.replaceFromRevision
    ) {
      const base = await getJourneyRevisionSnapshot(
        context,
        id,
        optionAdoption.revertToRevision
      )
      if (base) return { ...base, revision: current.revision }
    }
    return current
  }
  add(
    "periplus_get_journey",
    "Read Journey metadata, current revision and ordered event index.",
    readInput,
    z.object({ journey: metadataSchema, eventIndex: z.array(indexSchema) }),
    async ({ journeyId }) => {
      const journey = await read(journeyId)
      return { journey: metadata(journey), eventIndex: eventIndex(journey) }
    }
  )
  add(
    "periplus_get_event",
    "Read an event, confirmed receipts and complete photo membership. Use periplus_get_photo for image content.",
    readInput.extend({ eventId: id }),
    z.object({ journeyId: id, revision: z.number(), event: eventSchema }),
    async ({ journeyId, eventId }) => {
      const journey = await read(journeyId),
        event = journey.events.find((item) => item.id === eventId)
      if (!event) throw new RecordingNotFoundError()
      return {
        journeyId,
        revision: journey.revision,
        event: eventProjection(event),
      }
    }
  )
  add(
    "periplus_present_options",
    "Present route, place, verified transit, or preference options for the current Journey without saving any events. Use distinct IDs within each group and wait for the user's choice.",
    presentOptionsInputSchema,
    presentOptionsOutputSchema,
    async ({ journeyId: requestedJourneyId, group }) => {
      if (requestedJourneyId !== journeyId) throw new RecordingNotFoundError()
      const choices =
        group.kind === "constraint_chips" ? group.groups : group.options
      const choiceLists: { id: string }[][] = [choices]
      if (group.kind === "constraint_chips")
        choiceLists.push(...group.groups.map(({ chips }) => chips))
      for (const list of choiceLists) {
        if (new Set(list.map(({ id }) => id)).size !== list.length)
          throw new JourneyInputError(
            "Option IDs must be unique within a group."
          )
      }
      return {
        presented: true as const,
        groupId: group.groupId,
        kind: group.kind,
        optionCount:
          group.kind === "constraint_chips"
            ? group.groups.reduce((count, { chips }) => count + chips.length, 0)
            : group.options.length,
        group,
      }
    }
  )

  add(
    "periplus_batch_events",
    "Apply up to 100 ordered journey.update/event.add/update/move/remove operations atomically in one revision. New events default to PLANNED. Give adds a unique clientRef to reference them in later eventId/afterEventId fields; returned refMap contains persisted IDs. Editing, moving or removing RECORDED events requires allowRecorded: true on each operation and explicit user intent. Read the current revision first.",
    z
      .object({
        journeyId: id,
        expectedRevision: z.number().int().nonnegative(),
        idempotencyKey: id,
        operations: z.array(journeyBatchOperationSchema).min(1).max(100),
      })
      .strict(),
    writeOutput,
    async (input) => {
      if (input.journeyId !== journeyId) throw new RecordingNotFoundError()
      const key = createHash("sha256")
        .update(JSON.stringify([namespace, input.idempotencyKey]))
        .digest("hex")
      const isInitialReplacement =
        !replacedBase && optionAdoption?.revertToRevision !== undefined
      if (
        isInitialReplacement &&
        input.expectedRevision !== optionAdoption.replaceFromRevision
      ) {
        throw new JourneyRevisionConflictError()
      }
      const revertToRevision = isInitialReplacement
        ? optionAdoption.revertToRevision
        : undefined
      const addedStops = input.operations.filter(
        (op) => op.name === "event.add" && op.content.stage !== "RECORDED"
      ).length
      const nextAddedStops = totalAddedStops + addedStops
      const nextFirstParent = firstWriteParentRevision ?? input.expectedRevision
      const nextContiguous =
        lastWrittenRevision !== null
          ? contiguousWrites && input.expectedRevision === lastWrittenRevision
          : optionAdoption?.revertToRevision !== undefined
            ? input.expectedRevision === optionAdoption.replaceFromRevision
            : optionAdoption?.priorAppliedRevision !== undefined
              ? input.expectedRevision === optionAdoption.priorAppliedRevision
              : true
      const effectiveBaseRevision =
        optionAdoption?.revertToRevision !== undefined
          ? optionAdoption.revertToRevision
          : optionAdoption?.priorAppliedRevision !== undefined &&
              nextFirstParent === optionAdoption.priorAppliedRevision
            ? optionAdoption.baseRevision
            : nextFirstParent
      // Verify under the journey+message lock that this option group still
      // belongs to the active adoption before committing first or follow-up batches.
      const selectionGuard = optionAdoption
        ? {
            messageId: optionAdoption.messageId,
            groupId: optionAdoption.groupId,
            ...(currentSelectionVersion !== undefined
              ? { expectedVersion: currentSelectionVersion }
              : {}),
            ...(lastWrittenRevision !== null
              ? {
                  expectedAppliedRevision: lastWrittenRevision,
                  expectedOptionIds: optionAdoption.optionIds,
                }
              : optionAdoption.replaceFromRevision !== undefined
                ? {
                    expectedAppliedRevision: optionAdoption.replaceFromRevision,
                  }
                : optionAdoption.priorAppliedRevision !== undefined
                  ? {
                      expectedAppliedRevision:
                        optionAdoption.priorAppliedRevision,
                    }
                  : {
                      expectedAppliedRevision: null,
                    }),
          }
        : undefined
      const result = await mutateRecordingJourney(
        context,
        journeyId,
        {
          expectedRevision: input.expectedRevision,
          idempotencyKey: `agent-${key}`,
          command: {
            name: "journey.batch",
            operations: input.operations,
            ...(revertToRevision !== undefined ? { revertToRevision } : {}),
          },
          ...(optionAdoption
            ? {
                planningSelection: {
                  messageId: optionAdoption.messageId,
                  groupId: optionAdoption.groupId,
                  selection: {
                    optionId: optionAdoption.optionId,
                    optionIds: optionAdoption.optionIds,
                    baseRevision: effectiveBaseRevision,
                    addedStops: nextAddedStops,
                    canReplace: nextContiguous,
                  },
                },
              }
            : {}),
        },
        selectionGuard
      )
      if (revertToRevision !== undefined) replacedBase = true
      if (firstWriteParentRevision === null)
        firstWriteParentRevision = input.expectedRevision
      if (currentSelectionVersion !== undefined && !result.replayed)
        currentSelectionVersion++
      lastWrittenRevision = result.journey.revision
      contiguousWrites = nextContiguous
      totalAddedStops = nextAddedStops
      return {
        journeyId,
        revision: result.journey.revision,
        replayed: result.replayed,
        refMap: result.refMap,
        eventIndex: eventIndex(result.journey),
        journey: metadata(result.journey),
      }
    },
    true
  )
  add(
    "periplus_search_place",
    "Find real WGS84 places. Supply the destination city and an English or local-language localName for overseas places. Empty results are not permission to invent coordinates.",
    placeInput,
    placeOutput,
    searchPlace
  )
  add(
    "periplus_plan_route",
    "Query road distance and duration for walking, driving, taxi or bicycle. This does not query city bus or subway routes.",
    routeInput,
    routeOutput,
    planRoute
  )
  add(
    "periplus_plan_route_matrix",
    "Query road distances and durations between up to 20 WGS84 locations to compare stop ordering. City bus and subway routing are unsupported.",
    matrixInput,
    matrixOutput,
    planRouteMatrix
  )
  add(
    "periplus_search_trains",
    "Query actual intercity train numbers and schedules. Supply a travel date and origin/destination cities; overseas queries may need coordinates.",
    trainInput,
    trainOutput,
    searchTrains
  )
  add(
    "periplus_search_flights",
    "Query flight schedules with an estimated historical-route fallback. Only scheduleSource=live supplies real flight numbers and times; estimated results must be labeled and never expanded into invented flights.",
    flightInput,
    flightOutput,
    searchFlights
  )
  return tools
}

export function createAgentMcpServer(identity: AgentIdentity) {
  const server = new McpServer(
    { name: "periplus", version: "1.0.0" },
    {
      instructions:
        "Create a Journey only when the user requests it and journey:create is granted. Creation does not authorize editing: obtain a separate Journey grant before writing content. Edit only the authorized Journey. Read its current revision before writing. Dates do not control event order. Replay an uncertain write with the identical idempotencyKey and arguments, then read latest state. Upload images with multipart POST /api/agent/v1/journeys/{journeyId}/photos using file and uploadId and the same OAuth token, then attach assetId with periplus_set_event_photos. Never invent provider hotels, coordinates or resolved routes.",
    }
  )
  const definitions: (Tool & { scope: string })[] = []
  async function read(journeyId: string) {
    if (journeyId !== identity.grant.journeyId)
      throw new RecordingNotFoundError()
    return getRecordingJourney(identity.context, journeyId)
  }
  function register<I extends z.ZodObject, O extends z.ZodType>(
    name: string,
    description: string,
    inputSchema: I,
    successSchema: O,
    action: (input: z.output<I>) => Promise<z.output<O>>,
    write = false,
    scope = write ? "journey:write" : "journey:read"
  ) {
    const outputJson = {
      type: "object" as const,
      ...z.toJSONSchema(z.union([successSchema, errorSchema]), {
        io: "input",
        override: ({ zodSchema, jsonSchema }) => {
          // Domain timestamps accept epochs at input but always serialize as ISO strings.
          if (zodSchema === targetDateTimeSchema) {
            delete jsonSchema.anyOf
            jsonSchema.type = "string"
            jsonSchema.format = "date-time"
          }
        },
      }),
    }
    const outputSchema = fromJsonSchema(outputJson as JsonSchemaType)
    const annotations = {
      readOnlyHint: !write,
      destructiveHint:
        write &&
        !["periplus_create_event", "periplus_create_journey"].includes(name),
      idempotentHint: true,
      openWorldHint: false,
    }
    const callback = async (input: z.output<I>): Promise<CallToolResult> => {
      try {
        const structuredContent = (await action(
          input as z.output<I>
        )) as Record<string, unknown>
        return {
          resultType: "complete",
          content: [
            {
              type: "text",
              text: write ? "Saved to Journey." : "Journey data returned.",
            },
          ],
          structuredContent,
        }
      } catch (error) {
        const structuredContent = toolError(error)
        return {
          resultType: "complete",
          isError: true,
          content: [{ type: "text", text: structuredContent.message }],
          structuredContent,
        }
      }
    }
    server.registerTool(
      name,
      {
        description,
        inputSchema,
        outputSchema,
        annotations,
        scopeChallenge: requireScopes(scope),
      },
      callback as ToolCallback<I>
    )
    definitions.push({
      name,
      description,
      inputSchema: server.toolInputSchemaJson(name) as Tool["inputSchema"],
      outputSchema: outputJson as Tool["outputSchema"],
      annotations,
      scope,
    })
  }
  register(
    "periplus_list_journeys",
    "List the single authorized Journey.",
    z.object({}).strict(),
    z.object({ journeys: z.array(metadataSchema) }),
    async () => ({
      journeys: identity.grant.journeyId
        ? [metadata(await read(identity.grant.journeyId))]
        : [],
    })
  )
  for (const tool of createPlanningTools(
    identity.context,
    identity.grant.journeyId ?? "",
    identity.grant.id
  ))
    register(
      tool.name,
      tool.description,
      tool.inputSchema,
      tool.outputSchema,
      tool.execute,
      tool.write
    )
  register(
    "periplus_create_journey",
    "Create a private Journey only on the user's request. Requires journey:create; authorization alone creates nothing. Obtain a separate Journey grant to edit it.",
    journeyCreateSchema,
    z.object({ journey: metadataSchema, replayed: z.boolean() }),
    async (input) => {
      const key = createHash("sha256")
        .update(JSON.stringify([identity.grant.id, input.idempotencyKey]))
        .digest("hex")
      const result = await createRecordingJourney(identity.context, {
        ...input,
        idempotencyKey: `agent-${key}`,
      })
      return { journey: metadata(result.journey), replayed: result.replayed }
    },
    true,
    "journey:create"
  )
  register(
    "periplus_extract_receipt",
    "Read OCR candidates from a linked image or this grant's staged upload. Does not save a receipt. Confirm fields before periplus_add_receipt; manual fields work when OCR is unavailable.",
    readInput.extend({ assetId: id }),
    receiptExtractionSchema,
    async ({ journeyId, assetId }) => {
      await getAgentPhoto(identity, journeyId, assetId, true)
      return extractReceipt(identity.context, { assetId })
    }
  )
  const photoInput = readInput.extend({ assetId: id })
  const photoDescription =
    "Read image bytes for a photo or receipt already linked to the authorized Journey."
  const photoAnnotations = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  }
  server.registerTool(
    "periplus_get_photo",
    {
      description: photoDescription,
      inputSchema: photoInput,
      annotations: photoAnnotations,
      scopeChallenge: requireScopes("journey:read"),
    },
    async ({ journeyId, assetId }) => {
      try {
        const asset = await getAgentPhoto(identity, journeyId, assetId)
        let bytes: Buffer
        try {
          bytes = await assetOperator().read(asset.storageKey)
        } catch {
          throw new AssetStorageError()
        }
        return {
          resultType: "complete",
          content: [
            {
              type: "image",
              data: bytes.toString("base64"),
              mimeType: asset.mimeType,
            },
          ],
        }
      } catch (error) {
        const structuredContent = toolError(error)
        return {
          resultType: "complete",
          isError: true,
          content: [{ type: "text", text: structuredContent.message }],
          structuredContent,
        }
      }
    }
  )
  definitions.push({
    name: "periplus_get_photo",
    description: photoDescription,
    inputSchema: server.toolInputSchemaJson(
      "periplus_get_photo"
    ) as Tool["inputSchema"],
    annotations: photoAnnotations,
    scope: "journey:read",
  })
  const mutations = [
    [
      "periplus_revert_revision",
      "journey.revert",
      "Restore a previous Journey revision as a new revision; owner access is required. To undo one adjustment, target appliedRevision - 1 with expectedRevision = appliedRevision. A later edit causes REVISION_CONFLICT; never retry by overwriting a newer revision.",
    ],
    [
      "periplus_update_journey",
      "journey.update",
      "Update Journey title, description or status.",
    ],
    [
      "periplus_create_event",
      "event.add",
      "Create VISIT, MEAL, STAY or TRANSIT. Date and category are required. afterEventId null inserts first.",
    ],
    [
      "periplus_update_event",
      "event.update",
      "Patch only supplied event fields. Location/category changes can clear provider details and invalidate routes.",
    ],
    [
      "periplus_move_event",
      "event.move",
      "Move an event after another event, or first with afterEventId null.",
    ],
    [
      "periplus_remove_event",
      "event.remove",
      "Remove an event subject to current author and execution constraints.",
    ],
    [
      "periplus_set_event_photos",
      "photos.set",
      "Replace ONE event's COMPLETE ordered photo membership. Preserve photos you are not detaching; coverAssetId must belong to the submitted list. New or edited captions allow at most 100 characters; preserve longer existing captions unchanged.",
    ],
    [
      "periplus_update_photo",
      "photo.update",
      "Patch a photo caption or location.",
    ],
    [
      "periplus_move_photo",
      "photo.move",
      "Move a photo between two events within this Journey.",
    ],
    [
      "periplus_add_receipt",
      "receipt.add",
      "Save confirmed receipt fields and image to an event. OCR is optional; amounts are decimal strings.",
    ],
    [
      "periplus_update_receipt",
      "receipt.update",
      "Replace confirmed receipt fields, subject to existing author permissions.",
    ],
    [
      "periplus_remove_receipt",
      "receipt.remove",
      "Remove a receipt from an event, subject to existing author permissions.",
    ],
  ] as const
  for (const [name, commandName, description] of mutations) {
    const commandSchema = journeyCommandSchema.options.find(
      (option) => option.shape.name.value === commandName
    )!
    let input: z.ZodObject = (commandSchema as z.ZodObject).omit({ name: true })
    if (commandName === "event.add")
      input = input.omit({ receipt: true }).extend({
        content: agentEventInput.extend({
          date: eventDateSchema,
          category: z.enum(EVENT_CATEGORIES),
        }),
      })
    if (commandName === "event.update")
      input = input.extend({
        patch: agentEventInput.refine(
          (value) => Object.keys(value).length > 0,
          "At least one field must be supplied"
        ),
      })
    register(
      name,
      description,
      z
        .object({
          ...input.shape,
          journeyId: id,
          expectedRevision: z.number().int().nonnegative(),
          idempotencyKey: id,
        })
        .strict(),
      writeOutput,
      async (args) => {
        const { journeyId, expectedRevision, idempotencyKey, ...fields } = args
        if (journeyId !== identity.grant.journeyId)
          throw new RecordingNotFoundError()
        const key = createHash("sha256")
          .update(JSON.stringify([identity.grant.id, idempotencyKey]))
          .digest("hex")
        const result = await mutateRecordingJourney(
          identity.context,
          journeyId,
          {
            expectedRevision,
            idempotencyKey: `agent-${key}`,
            command: { name: commandName, ...fields } as JourneyCommand,
          }
        )
        const event = result.journey.events.find(
          (item) => item.id === result.eventId
        )
        return {
          journeyId,
          revision: result.journey.revision,
          replayed: result.replayed,
          ...(result.refMap ? { refMap: result.refMap } : {}),
          ...(event ? { event: eventProjection(event) } : {}),
          eventIndex: eventIndex(result.journey),
          journey: metadata(result.journey),
        }
      },
      true
    )
  }
  // Keep write handlers registered for scope challenges, while hiding them from read-only discovery.
  server.server.setRequestHandler("tools/list", () => ({
    tools: definitions
      .filter((tool) => identity.scopes.includes(tool.scope))
      .map(({ scope, ...tool }) => {
        void scope
        return tool
      }),
  }))
  return server
}

export function agentMcpHandler(identity: AgentIdentity) {
  return createMcpHandler(() => createAgentMcpServer(identity), {
    legacy: "stateless",
    onerror: (error) => console.error("MCP request failed", error),
  })
}
export function mcpAuthInfo(identity: AgentIdentity) {
  return {
    token: identity.token,
    clientId: identity.grant.clientId,
    scopes: identity.scopes,
    resource: new URL(agentResource),
    resourceMetadataUrl: new URL(
      "/.well-known/oauth-protected-resource/api/mcp",
      agentResource
    ).href,
  }
}
