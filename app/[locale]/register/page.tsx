import { pagePath } from "@/lib/i18n/server"
import { redirect } from "next/navigation"
import { getCurrentUser } from "@/modules/auth/server/context"
import AuthSplitLayout from "@/modules/auth/ui/AuthSplitLayout"
import RegisterForm from "@/modules/auth/react/RegisterFormController"

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string | string[] }>
}) {
  if (await getCurrentUser()) redirect(await pagePath("/journeys"))
  const { code } = await searchParams
  const initialCode = typeof code === "string" ? code : ""
  return (
    <AuthSplitLayout register>
      <RegisterForm key={initialCode} initialCode={initialCode} />
    </AuthSplitLayout>
  )
}
