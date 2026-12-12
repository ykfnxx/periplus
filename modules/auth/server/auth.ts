import { betterAuth } from "better-auth"
import { nextCookies } from "better-auth/next-js"
import {
  invitationDatabase,
  authorizeRegistration,
  requireRegistrationInvite,
} from "./registration"
import { admin } from "better-auth/plugins"
import { periplusServerConfig } from "@/config/periplus.server"

export const auth = betterAuth({
  baseURL: periplusServerConfig.app.baseUrl,
  secret: periplusServerConfig.auth.secret,
  database: invitationDatabase,
  session: { cookieCache: { enabled: true, maxAge: 120 } },
  user: {
    additionalFields: {
      invitedByCodeId: {
        type: "string",
        required: false,
        input: false,
        returned: false,
      },
    },
  },
  hooks: { before: requireRegistrationInvite },
  databaseHooks: {
    user: {
      create: {
        before: async (user, ctx) => {
          if (ctx?.path === "/sign-up/email") {
            const invitedByCodeId = await authorizeRegistration(ctx.headers)
            return { data: { ...user, invitedByCodeId } }
          }
        },
      },
    },
  },
  emailAndPassword: {
    enabled: true,
  },
  plugins: [
    admin({
      defaultRole: "user",
      adminRoles: ["admin"],
      bannedUserMessage: "账号已停用，请联系管理员。",
    }),
    nextCookies(),
  ],
})
