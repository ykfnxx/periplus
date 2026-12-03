import { fireEvent, render } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import MediaGallery, {
  type GalleryPhoto,
} from "@/modules/travelogue/ui/photos/MediaGallery"

const photos: GalleryPhoto[] = [
  { id: "p1", url: "/api/assets/p1", caption: "Photo 1" },
  { id: "p2", url: "/api/assets/p2", caption: "Photo 2" },
]

function swipeLeft(target: Element, pointerId = 1) {
  fireEvent.pointerDown(target, {
    button: 0,
    buttons: 1,
    pointerId,
    pointerType: "mouse",
    clientX: 260,
    clientY: 200,
  })
  fireEvent.pointerMove(target, {
    buttons: 1,
    pointerId,
    pointerType: "mouse",
    clientX: 220,
    clientY: 200,
  })
  fireEvent.pointerMove(target, {
    buttons: 1,
    pointerId,
    pointerType: "mouse",
    clientX: 140,
    clientY: 200,
  })
  fireEvent.pointerUp(target, {
    button: 0,
    buttons: 0,
    pointerId,
    pointerType: "mouse",
    clientX: 140,
    clientY: 200,
  })
}

describe("MediaGallery pointer gesture recovery", () => {
  it("switches on the very first horizontal swipe after dragging vertically out and releasing outside", () => {
    const onIndex = vi.fn()
    const { container } = render(
      <MediaGallery photos={photos} index={0} onIndex={onIndex} />
    )
    const media = container.querySelector("[data-gallery-media]")!

    // Press near top edge and drag vertically upward out of the photo, then release outside
    // (no pointerup event reaches the gallery media element).
    fireEvent.pointerDown(media, {
      button: 0,
      buttons: 1,
      pointerId: 1,
      pointerType: "mouse",
      clientX: 200,
      clientY: 24,
    })
    fireEvent.pointerMove(media, {
      buttons: 1,
      pointerId: 1,
      pointerType: "mouse",
      clientX: 200,
      clientY: 4,
    })
    fireEvent.pointerUp(window, {
      button: 0,
      buttons: 0,
      pointerId: 1,
      pointerType: "mouse",
      clientX: 200,
      clientY: -30,
    })
    expect(onIndex).not.toHaveBeenCalled()

    // First horizontal swipe in the center must immediately advance to photo 2.
    swipeLeft(media, 1)
    expect(onIndex).toHaveBeenCalledTimes(1)
    expect(onIndex).toHaveBeenCalledWith(1)
  })

  it("switches on the first horizontal swipe even after releasing outside before axis lock or outside window", () => {
    const onIndex = vi.fn()
    const { container } = render(
      <MediaGallery photos={photos} index={0} onIndex={onIndex} />
    )
    const media = container.querySelector("[data-gallery-media]")!

    // Case 1: Press near top edge, move <6px before leaving, release on window.
    fireEvent.pointerDown(media, {
      button: 0,
      buttons: 1,
      pointerId: 1,
      pointerType: "mouse",
      clientX: 200,
      clientY: 2,
    })
    fireEvent.pointerUp(window, {
      button: 0,
      buttons: 0,
      pointerId: 1,
      pointerType: "mouse",
      clientX: 200,
      clientY: -10,
    })

    swipeLeft(media, 1)
    expect(onIndex).toHaveBeenCalledTimes(1)
    expect(onIndex).toHaveBeenCalledWith(1)

    // Case 2: Press and release completely outside the OS window (no pointerup anywhere).
    onIndex.mockClear()
    fireEvent.pointerDown(media, {
      button: 0,
      buttons: 1,
      pointerId: 1,
      pointerType: "mouse",
      clientX: 200,
      clientY: 20,
    })
    swipeLeft(media, 1)
    expect(onIndex).toHaveBeenCalledTimes(1)
    expect(onIndex).toHaveBeenCalledWith(1)
  })

  it("preserves normal click, wheel, and keyboard navigation", () => {
    const onIndex = vi.fn()
    const onImageClick = vi.fn()
    const { container, getByRole } = render(
      <MediaGallery
        photos={photos}
        index={0}
        onIndex={onIndex}
        onImageClick={onImageClick}
      />
    )
    const media = container.querySelector("[data-gallery-media]")!
    const button = getByRole("button", { name: "打开照片大图" })
    const region = getByRole("region", { name: "照片轮播" })

    // Normal click opens lightbox.
    fireEvent.pointerDown(media, {
      button: 0,
      buttons: 1,
      pointerId: 1,
      pointerType: "mouse",
      clientX: 150,
      clientY: 150,
    })
    fireEvent.pointerUp(media, {
      button: 0,
      buttons: 0,
      pointerId: 1,
      pointerType: "mouse",
      clientX: 150,
      clientY: 150,
    })
    fireEvent.click(button)
    expect(onImageClick).toHaveBeenCalledTimes(1)

    // Horizontal wheel switches photo.
    fireEvent.wheel(region, { deltaX: 40, deltaY: 0 })
    expect(onIndex).toHaveBeenCalledWith(1)

    // ArrowRight switches photo.
    onIndex.mockClear()
    fireEvent.keyDown(region, { key: "ArrowRight" })
    expect(onIndex).toHaveBeenCalledWith(1)
  })
})
