import AppKit

@main struct NativeChecks {
  static func main() throws {
    var checks = 0
    func check(_ condition: @autoclosure () -> Bool, _ label: String) {
      precondition(condition(), label)
      checks += 1
    }
    let screens = [
      CGRect(x: 0, y: 0, width: 1440, height: 900),
      CGRect(x: -1920, y: 0, width: 1920, height: 1080),
      CGRect(x: 0, y: -900, width: 1440, height: 900),
    ]
    for screen in screens {
      for anchor in [
        CGPoint(x: screen.minX + 30, y: screen.minY + 30),
        CGPoint(x: screen.maxX - 30, y: screen.maxY - 30), CGPoint(x: screen.midX, y: screen.midY),
      ] {
        let original = anchor
        let rect = PanelGeometry.place(
          size: CGSize(width: 340, height: 330), near: anchor, screen: screen)
        check(screen.contains(rect), "panel must fit screen")
        check(anchor == original, "pet foot must not change when panel opens")
      }
    }
    var spring = SpringValue()
    spring.target = 1
    for _ in 0..<8 { spring.step(1 / 60) }
    let before = spring.value
    let velocity = spring.velocity
    spring.target = 0
    check(
      spring.value == before && spring.velocity == velocity,
      "retarget preserves presentation and velocity")
    for _ in 0..<180 { spring.step(1 / 60) }
    check(spring.value == 0, "reverse settles back at origin")
    let old = try JSONDecoder().decode(InteractionSettings.self, from: Data("{}".utf8))
    check(old.actions.count == 2 && old.hotkeys.count == 5, "old settings get defaults")
    check(!old.showBodySeams, "legacy settings hide raster seams by default")
    var seamSettings = old
    seamSettings.showBodySeams = true
    let restored = try JSONDecoder().decode(
      InteractionSettings.self, from: JSONEncoder().encode(seamSettings))
    check(restored.showBodySeams, "body seam preference survives restart")
    let equivalent = try HotKeySpec("ctrl+alt+cmd+b") == HotKeySpec("cmd+ctrl+alt+b")
    check(equivalent, "equivalent hotkeys normalize")
    do {
      _ = try HotKeySpec("b")
      fatalError("bare key accepted")
    } catch { checks += 1 }
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(
      "boopi-native-tests-\(UUID())")
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: folder) }
    let board = NSPasteboard.withUniqueName()
    defer { board.releaseGlobally() }
    let text = SavedItem(
      id: "1", name: "Text", kind: "text", createdAt: 0, bytes: 3, text: "a\nb", path: "")
    _ = try copyItem(text, to: board)
    check(board.string(forType: .string) == "a\nb", "text copy preserves full content")
    let link = SavedItem(
      id: "2", name: "Link", kind: "link", createdAt: 0, bytes: 1,
      text: "https://example.com/a?q=1", path: "")
    _ = try copyItem(link, to: board)
    check(board.string(forType: .string) == link.text, "link is copied, not opened")
    let missing = SavedItem(
      id: "3", name: "Missing", kind: "file", createdAt: 0, bytes: 0, text: nil,
      path: folder.appendingPathComponent("missing").path)
    do {
      _ = try copyItem(missing, to: board)
      fatalError("missing file copied")
    } catch {
      check(board.string(forType: .string) == link.text, "failure preserves existing clipboard")
    }
    let file = folder.appendingPathComponent("sample.txt")
    try Data("content".utf8).write(to: file)
    let item = SavedItem(
      id: "4", name: "sample.txt", kind: "file", createdAt: 0, bytes: 7, text: nil, path: file.path)
    _ = try copyItem(item, to: board)
    check(board.string(forType: .fileURL) == file.absoluteString, "file copy uses native file URL")
    let bitmap = NSBitmapImageRep(
      bitmapDataPlanes: nil, pixelsWide: 2, pixelsHigh: 2, bitsPerSample: 8, samplesPerPixel: 4,
      hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    for x in 0..<2 {
      for y in 0..<2 {
        bitmap.setColor(NSColor(deviceRed: 1, green: 0.5, blue: 0, alpha: 1), atX: x, y: y)
      }
    }
    let png = folder.appendingPathComponent("sample.png")
    try bitmap.representation(using: .png, properties: [:])!.write(to: png)
    let image = SavedItem(
      id: "5", name: "sample.png", kind: "file", createdAt: 0, bytes: 1, text: nil, path: png.path)
    _ = try copyItem(image, to: board)
    check(
      board.data(forType: .png) != nil && board.data(forType: .tiff) != nil,
      "image copy has image representations")
    check(board.string(forType: .fileURL) == png.absoluteString, "image also has file URL")
    let jpeg = folder.appendingPathComponent("sample.jpg")
    try bitmap.representation(using: .jpeg, properties: [:])!.write(to: jpeg)
    _ = try copyItem(
      SavedItem(
        id: "6", name: "sample.jpg", kind: "file", createdAt: 0, bytes: 1, text: nil,
        path: jpeg.path), to: board)
    check(
      board.data(forType: .png) != nil && board.string(forType: .fileURL) == jpeg.absoluteString,
      "JPEG provides image and file representations")
    let broken = folder.appendingPathComponent("broken.png")
    try Data("not an image".utf8).write(to: broken)
    let warning = try copyItem(
      SavedItem(
        id: "7", name: "broken.png", kind: "file", createdAt: 0, bytes: 1, text: nil,
        path: broken.path), to: board)
    check(warning.contains("未能"), "failed image decoding is explicit")
    check(
      board.string(forType: .fileURL) == broken.absoluteString && board.data(forType: .png) == nil,
      "failed decoding still copies file")
    let malformed = try JSONDecoder().decode(
      InteractionSettings.self, from: Data("{\"actions\":[],\"hotkeys\":[]}".utf8))
    check(
      malformed.actions == CustomAction.defaults && malformed.hotkeys.count == 5,
      "invalid counts migrate to defaults")
    do {
      let holder = HotKeys { _ in }
      let other = HotKeys { _ in }
      let first = ["q", "w", "e", "r", "t"].map { "ctrl+alt+cmd+shift+" + $0 }
      let second = ["a", "s", "d", "f", "g"].map { "ctrl+alt+cmd+shift+" + $0 }
      if holder.replace(first) == nil && other.replace(second) == nil {
        check(other.replace(first) != nil, "native registry rejects another owner's keys")
        check(other.current == second, "conflict restores old shortcut mapping")
        check(other.refs.count == 5, "all old registrations are restored")
      } else {
        print("Hotkey conflict integration skipped: test combinations already occupied")
      }
    }
    print("Native checks: \(checks) passed")
  }
}
