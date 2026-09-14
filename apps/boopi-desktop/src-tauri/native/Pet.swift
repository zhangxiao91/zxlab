import AppKit
import QuartzCore

final class GestureZone: NSView {
  weak var owner: Companion?
  var belly = false
  var down: CGPoint?
  var initial: CGPoint = .zero
  var moved = false
  override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
  override func updateTrackingAreas() {
    trackingAreas.forEach(removeTrackingArea)
    addTrackingArea(
      NSTrackingArea(
        rect: bounds, options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect], owner: self)
    )
    super.updateTrackingAreas()
  }
  override func mouseEntered(with event: NSEvent) { if !belly { owner?.hoverMenu(true) } }
  override func mouseExited(with event: NSEvent) { if !belly { owner?.hoverMenu(false) } }
  override func mouseDown(with event: NSEvent) {
    down = NSEvent.mouseLocation
    initial = owner?.foot ?? .zero
    moved = false
  }
  override func mouseDragged(with event: NSEvent) {
    guard let down, let owner else { return }
    let point = NSEvent.mouseLocation
    if hypot(point.x - down.x, point.y - down.y) > 5 {
      moved = true
      owner.collapse()
      owner.moveFoot(CGPoint(x: initial.x + point.x - down.x, y: initial.y + point.y - down.y))
    }
  }
  override func mouseUp(with event: NSEvent) {
    if moved {
      owner?.persistAnchor()
      return
    }
    if belly { if event.clickCount == 2 { owner?.quickRetrieve() } } else { owner?.toggleMenu() }
  }
  override func accessibilityPerformPress() -> Bool {
    if belly { owner?.quickRetrieve() } else { owner?.toggleMenu() }
    return true
  }
}
final class PetView: NSView {
  weak var owner: Companion?
  let atlas: NSImage
  var extensionSpring = SpringValue()
  var noseSpring = SpringValue(value: 1, velocity: 0, target: 1)
  var swallowSpring = SpringValue(value: 1, velocity: 0, target: 1)
  var swallowImage: NSImage?
  var ticker: Timer?
  var lastTime = CACurrentMediaTime()
  var idleFrame = 0
  var idleTime: Double = 0
  var dragged = false
  var down: CGPoint?
  var original: CGPoint = .zero
  let noseZone = GestureZone()
  let bellyZone = GestureZone()
  override var isFlipped: Bool { true }
  init(atlas: NSImage, owner: Companion) {
    self.atlas = atlas
    super.init(frame: CGRect(x: 0, y: 0, width: 192, height: 320))
    self.owner = owner
    registerForDraggedTypes([.fileURL, .string, .URL, .png, .tiff])
    for (zone, label) in [(noseZone, "鼻子：打开收藏菜单"), (bellyZone, "腹部：双击取回最新收藏")] {
      zone.owner = owner
      zone.setAccessibilityElement(true)
      zone.setAccessibilityRole(.button)
      zone.setAccessibilityLabel(label)
      addSubview(zone)
    }
    bellyZone.belly = true
    updateZones()
  }
  required init?(coder: NSCoder) { fatalError() }
  override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
  func frameImage(_ frame: Int = 0) -> NSImage {
    let result = NSImage(size: CGSize(width: 192, height: 208))
    result.lockFocus()
    atlas.draw(
      in: CGRect(x: 0, y: 0, width: 192, height: 208),
      from: CGRect(x: frame * 192, y: Int(atlas.size.height) - 208, width: 192, height: 208),
      operation: .copy, fraction: 1)
    result.unlockFocus()
    return result
  }
  func updateZones() {
    let s = owner?.scale ?? 1
    let e = extensionSpring.value
    noseZone.frame = CGRect(x: 48 * s, y: (112 + 53 - e) * s, width: 96 * s, height: 82 * s)
    bellyZone.frame = CGRect(x: 38 * s, y: 247 * s, width: 116 * s, height: 37 * s)
  }
  func animate(stretch: Double? = nil, nose: Double? = nil, swallow: Double? = nil) {
    if let stretch { extensionSpring.target = stretch }
    if let nose { noseSpring.target = nose }
    if let swallow { swallowSpring.target = swallow }
    if NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
      extensionSpring.value = extensionSpring.target
      noseSpring.value = noseSpring.target
      swallowSpring.value = swallowSpring.target
      needsDisplay = true
      updateZones()
      owner?.positionRetrieval()
      return
    }
    guard ticker == nil else { return }
    lastTime = CACurrentMediaTime()
    ticker = Timer.scheduledTimer(withTimeInterval: 1 / 60, repeats: true) { [weak self] _ in
      guard let self else { return }
      let now = CACurrentMediaTime()
      let dt = min(now - self.lastTime, 0.05)
      self.lastTime = now
      self.extensionSpring.step(dt)
      self.noseSpring.step(dt, response: 0.24)
      self.swallowSpring.step(dt, response: 0.22)
      self.updateZones()
      self.needsDisplay = true
      self.owner?.positionRetrieval()
      if self.extensionSpring.value == self.extensionSpring.target
        && self.noseSpring.value == self.noseSpring.target
        && self.swallowSpring.value == self.swallowSpring.target
      {
        self.ticker?.invalidate()
        self.ticker = nil
      }
    }
  }
  override func draw(_ dirtyRect: NSRect) {
    guard let context = NSGraphicsContext.current?.cgContext else { return }
    let s = owner?.scale ?? 1
    context.saveGState()
    context.scaleBy(x: s, y: s)
    let image = frameImage(idleFrame)
    // Draw separate anatomical slices: head moves, torso lengthens, feet stay fixed.
    func slice(_ sourceY: CGFloat, _ height: CGFloat, _ y: CGFloat, _ destHeight: CGFloat) {
      image.draw(
        in: CGRect(x: 0, y: y, width: 192, height: destHeight),
        from: CGRect(x: 0, y: 208 - sourceY - height, width: 192, height: height),
        operation: .sourceOver, fraction: 1, respectFlipped: true, hints: nil)
    }
    let e = extensionSpring.value
    if owner?.settings.showBodySeams == true {
      slice(0, 125, 112 - e, 125)
      slice(125, 53, 237 - e, 53 + e)
      slice(178, 30, 290, 30)
    } else if abs(e) < 0.001 {
      // A single raster draw has no fractional-pixel seams at rest.
      slice(0, 208, 112, 208)
    } else {
      // Overlap at anatomical boundaries to cover antialiased sampling edges.
      slice(124, 55, 236 - e, 55 + e)
      slice(0, 125, 112 - e, 125)
      slice(178, 30, 290, 30)
    }
    let n = noseSpring.value
    if n > 1.001 {
      let rect = CGRect(x: 96 - 45 * n, y: 112 + 91 - e - 38 * n, width: 90 * n, height: 76 * n)
      context.saveGState()
      NSBezierPath(ovalIn: rect).addClip()
      image.draw(
        in: rect, from: CGRect(x: 51, y: 208 - 129, width: 90, height: 76), operation: .sourceOver,
        fraction: 1, respectFlipped: true, hints: nil)
      context.restoreGState()
    }
    if let icon = swallowImage, swallowSpring.value < 0.999 {
      let p = swallowSpring.value
      let size = 42 * (1 - p)
      icon.draw(
        in: CGRect(
          x: 96 - size / 2, y: 112 + 90 - e - 55 * (1 - p) - size / 2, width: size, height: size),
        from: .zero, operation: .sourceOver, fraction: 1 - p, respectFlipped: true, hints: nil)
    }
    context.restoreGState()
  }
  func insideNose(_ info: NSDraggingInfo) -> Bool {
    noseZone.frame.insetBy(dx: -12, dy: -12).contains(convert(info.draggingLocation, from: nil))
  }
  override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
    draggingUpdated(sender)
  }
  override func draggingUpdated(_ sender: NSDraggingInfo) -> NSDragOperation {
    let inside = insideNose(sender)
    animate(nose: inside ? 1.22 : 1)
    owner?.cancelHover()
    return inside && owner?.saving == false ? .copy : []
  }
  override func draggingExited(_ sender: NSDraggingInfo?) { animate(nose: 1) }
  override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
    guard insideNose(sender), let owner, !owner.saving else { return false }
    owner.collect(sender.draggingPasteboard)
    return true
  }
  override func mouseDown(with event: NSEvent) {
    down = NSEvent.mouseLocation
    original = owner?.foot ?? .zero
    dragged = false
  }
  override func mouseDragged(with event: NSEvent) {
    guard let down else { return }
    let p = NSEvent.mouseLocation
    if hypot(p.x - down.x, p.y - down.y) > 5 {
      dragged = true
      owner?.collapse()
      owner?.moveFoot(CGPoint(x: original.x + p.x - down.x, y: original.y + p.y - down.y))
    }
  }
  override func mouseUp(with event: NSEvent) { if dragged { owner?.persistAnchor() } }
}
final class FileDragView: NSView, NSDraggingSource {
  weak var owner: Companion?
  let item: SavedItem
  let icon: NSImage
  var down: NSEvent?
  init(item: SavedItem, icon: NSImage, owner: Companion) {
    self.item = item
    self.icon = icon
    self.owner = owner
    super.init(frame: CGRect(x: 0, y: 0, width: 124, height: 60))
    setAccessibilityElement(true)
    setAccessibilityRole(.button)
    setAccessibilityLabel("拖出文件：\(item.name)")
  }
  required init?(coder: NSCoder) { fatalError() }
  override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
  override func draw(_ dirtyRect: NSRect) {
    icon.draw(
      in: CGRect(x: 46, y: 24, width: 32, height: 32), from: .zero, operation: .sourceOver,
      fraction: 1)
    let paragraph = NSMutableParagraphStyle()
    paragraph.alignment = .center
    paragraph.lineBreakMode = .byTruncatingMiddle
    (item.name as NSString).draw(
      in: CGRect(x: 8, y: 5, width: 108, height: 16),
      withAttributes: [
        .font: NSFont.systemFont(ofSize: 10, weight: .medium), .foregroundColor: NSColor.labelColor,
        .paragraphStyle: paragraph,
      ])
  }
  override func mouseDown(with event: NSEvent) { down = event }
  override func mouseDragged(with event: NSEvent) {
    guard let down,
      hypot(
        event.locationInWindow.x - down.locationInWindow.x,
        event.locationInWindow.y - down.locationInWindow.y) > 4
    else { return }
    self.down = nil
    let drag = NSDraggingItem(pasteboardWriter: URL(fileURLWithPath: item.path) as NSURL)
    drag.setDraggingFrame(CGRect(x: 46, y: 24, width: 32, height: 32), contents: icon)
    let session = beginDraggingSession(with: [drag], event: event, source: self)
    session.animatesToStartingPositionsOnCancelOrFail = true
  }
  func draggingSession(
    _ session: NSDraggingSession, sourceOperationMaskFor context: NSDraggingContext
  ) -> NSDragOperation { .copy }
  func draggingSession(
    _ session: NSDraggingSession, endedAt screenPoint: NSPoint, operation: NSDragOperation
  ) { if !operation.isEmpty { owner?.collapse() } }
}
