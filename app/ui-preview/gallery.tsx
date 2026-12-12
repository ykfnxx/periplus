"use client"
import "@/styles/app.css"
import "@/styles/moments-composer.css"
import "@/styles/moments-wheel.css"
import "@/styles/moments-map.css"
import { LocaleProvider } from "@/lib/i18n/react"
import { useState } from "react"
import RecordingWorkbench from "@/modules/travelogue/ui/workbench/RecordingWorkbench.preview"
import EventEditor from "@/modules/travelogue/ui/events/EventEditor.preview"
import DraftEditor from "@/modules/travelogue/ui/drafts/DraftEditor.preview"
import PhotoPanel from "@/modules/travelogue/ui/photos/PhotoPanel.preview"
import ReceiptImport from "@/modules/travelogue/ui/receipts/ReceiptImport.preview"
import ShareManager from "@/modules/travelogue/ui/sharing/ShareManager.preview"
import JourneyLibrary from "@/modules/travelogue/ui/library/JourneyLibrary.preview"
import JourneyMembers from "@/modules/travelogue/ui/collaboration/JourneyMembers.preview"
import InkLanding from "@/modules/auth/ui/InkLanding"
import LoginForm from "@/modules/auth/ui/LoginForm.preview"
import RegisterForm from "@/modules/auth/ui/RegisterForm.preview"
import AgentKeyManager from "@/modules/agent/ui/AgentKeyManager.preview"
import type { PreviewVariant } from "@/modules/travelogue/ui/workbench/fixtures.preview"
const scenes = {
  工作台: RecordingWorkbench,
  事件编辑: EventEditor,
  本机草稿: DraftEditor,
  照片: PhotoPanel,
  账单: ReceiptImport,
  分享: ShareManager,
  旅程目录: JourneyLibrary,
  同行者: JourneyMembers,
  首页: InkLanding,
  登录: LoginForm,
  注册: RegisterForm,
  Agent密钥: AgentKeyManager,
}
export default function PreviewGallery() {
  const [scene, setScene] = useState<keyof typeof scenes>("事件编辑")
  const [variant, setVariant] = useState<PreviewVariant>("ready")
  const [english, setEnglish] = useState(false)
  const Scene = scenes[scene]
  return (
    <>
      <nav
        aria-label="组件预览"
        className="fixed top-2 right-2 z-[100] flex gap-2 rounded-xl border border-ink-15 bg-soft-white p-2 text-sm shadow-periplus"
      >
        <select
          aria-label="预览组件"
          value={scene}
          onChange={(event) =>
            setScene(event.target.value as keyof typeof scenes)
          }
        >
          {Object.keys(scenes).map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <select
          aria-label="预览状态"
          value={variant}
          onChange={(event) => setVariant(event.target.value as PreviewVariant)}
        >
          {(["ready", "empty", "busy", "error", "conflict"] as const).map(
            (state) => (
              <option key={state}>{state}</option>
            )
          )}
        </select>
        <button onClick={() => setEnglish(!english)}>
          {english ? "中文" : "EN"}
        </button>
      </nav>
      <LocaleProvider locale={english ? "en" : "zh-CN"}>
        <Scene key={`${scene}:${variant}:${english}`} variant={variant} />
      </LocaleProvider>
    </>
  )
}
