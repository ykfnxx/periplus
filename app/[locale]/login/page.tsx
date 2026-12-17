import { pagePath } from "@/lib/i18n/server"
import { getWebAccount } from "@/lib/web/core-api"
import { redirect } from "next/navigation"
import AuthSplitLayout from "@/modules/auth/ui/AuthSplitLayout"
import LoginForm from "@/modules/auth/react/LoginFormController"

export default async function LoginPage() {
  if (await getWebAccount()) redirect(await pagePath("/journeys"))
  return (
    <AuthSplitLayout>
      <LoginForm />
    </AuthSplitLayout>
  )
}
