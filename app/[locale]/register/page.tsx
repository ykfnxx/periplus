import { pagePath } from "@/lib/i18n/server"
import { getWebAccount } from "@/lib/web/core-api"
import { redirect } from "next/navigation"
import AuthSplitLayout from "@/modules/auth/ui/AuthSplitLayout"
import RegisterForm from "@/modules/auth/react/RegisterFormController"

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string | string[] }>
}) {
  if (await getWebAccount()) redirect(await pagePath("/journeys"))
  const { code } = await searchParams
  const initialCode = typeof code === "string" ? code : ""
  return (
    <AuthSplitLayout register>
      <RegisterForm key={initialCode} initialCode={initialCode} />
    </AuthSplitLayout>
  )
}
