import { act, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import InkSettleText, { segmentInkText } from "@/modules/agent/ui/InkSettleText"

function mockReducedMotion(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("prefers-reduced-motion") ? matches : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe("InkSettleText", () => {
  it("segments Chinese sentences into word-level chunks", () => {
    const segments = segmentInkText("已为您整理三条西湖路线。")
    expect(segments.join("")).toBe("已为您整理三条西湖路线。")
    expect(segments.length).toBeGreaterThan(1)
    expect(segments.length).toBeLessThan("已为您整理三条西湖路线。".length)
  })

  it("renders word spans with cursor while streaming and collapses to plain text when complete", () => {
    mockReducedMotion(false)
    const { container, rerender } = render(
      <InkSettleText text="西湖两日慢游方案已就绪。" streaming />
    )
    const paragraph = container.querySelector("p")
    expect(paragraph).toHaveAttribute("data-ink-streaming", "true")
    expect(paragraph?.querySelectorAll("span").length).toBeGreaterThan(2)

    rerender(<InkSettleText text="西湖两日慢游方案已就绪。" streaming={false} />)
    expect(paragraph).not.toHaveAttribute("data-ink-streaming")
    expect(paragraph?.querySelectorAll("span")).toHaveLength(0)
    expect(screen.getByText("西湖两日慢游方案已就绪。")).toBeVisible()
  })

  it("batches rapid streaming updates per animation frame", () => {
    mockReducedMotion(false)
    const callbacks: FrameRequestCallback[] = []
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      callbacks.push(cb)
      return callbacks.length
    })
    const { container, rerender } = render(
      <InkSettleText text="西湖" streaming />
    )
    rerender(<InkSettleText text="西湖两日" streaming />)
    rerender(<InkSettleText text="西湖两日慢游" streaming />)
    expect(callbacks).toHaveLength(1)
    act(() => {
      callbacks[0](16)
    })
    expect(container.querySelector("p")?.textContent).toBe("西湖两日慢游")
  })

  it("skips per-segment spans when prefers-reduced-motion is enabled", () => {
    mockReducedMotion(true)
    const { container } = render(
      <InkSettleText text="直接呈现完整短句。" streaming />
    )
    const paragraph = container.querySelector("p")
    expect(paragraph?.textContent).toBe("直接呈现完整短句。")
    // Only the static cursor span remains; no per-word motion spans.
    expect(paragraph?.querySelectorAll("span")).toHaveLength(1)
  })
})
