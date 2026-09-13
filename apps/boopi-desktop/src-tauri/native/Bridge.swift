import AppKit
import Carbon
import ImageIO
import QuartzCore

public typealias RustCall = @convention(c) (UnsafePointer<CChar>) -> UnsafeMutablePointer<CChar>?
public typealias RustFree = @convention(c) (UnsafeMutablePointer<CChar>) -> Void
var rustCall: RustCall!
var rustFree: RustFree!
var companion: Companion?

func request(_ object: [String: Any]) throws -> [String: Any] {
  let data = try JSONSerialization.data(withJSONObject: object)
  let string = String(decoding: data, as: UTF8.self)
  let response = string.withCString { rustCall($0) }
  guard let response else { throw failure("存储服务没有响应。") }
  defer { rustFree(response) }
  let result =
    try JSONSerialization.jsonObject(with: Data(String(cString: response).utf8)) as? [String: Any]
    ?? [:]
  if let error = result["error"] as? String { throw failure(error) }
  return result
}
func failure(_ message: String) -> NSError {
  NSError(domain: "Boopi", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
}

@_cdecl("boopi_native_boot")
public func boot(_ json: UnsafePointer<CChar>, _ call: RustCall, _ release: RustFree) {
  rustCall = call
  rustFree = release
  let config =
    (try? JSONSerialization.jsonObject(with: Data(String(cString: json).utf8))) as? [String: Any]
    ?? [:]
  companion = Companion(config)
}
@_cdecl("boopi_native_action")
public func nativeAction(_ value: UnsafePointer<CChar>) {
  let action = String(cString: value)
  DispatchQueue.main.async { companion?.action(action) }
}

final class FloatingPanel: NSPanel {
  var allowsKeyboard = false
  override var canBecomeKey: Bool { allowsKeyboard }
  override var canBecomeMain: Bool { false }
  init(size: CGSize, title: String) {
    super.init(
      contentRect: CGRect(origin: .zero, size: size),
      styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
    self.title = title
    isOpaque = false
    backgroundColor = .clear
    hasShadow = false
    level = .floating
    hidesOnDeactivate = false
    isReleasedWhenClosed = false
    collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
    acceptsMouseMovedEvents = true
  }
  override func cancelOperation(_ sender: Any?) { companion?.collapse() }
}
final class ActionButton: NSButton {
  var invoke: (() -> Void)?
  init(_ title: String, symbol: String, action: @escaping () -> Void) {
    super.init(frame: .zero)
    self.title = title
    self.invoke = action
    image = NSImage(systemSymbolName: symbol, accessibilityDescription: nil)
    imagePosition = .imageAbove
    imageScaling = .scaleProportionallyDown
    font = .systemFont(ofSize: 12, weight: .medium)
    isBordered = false
    target = self
    self.action = #selector(run)
    setAccessibilityLabel(title)
  }
  required init?(coder: NSCoder) { fatalError() }
  @objc func run() { invoke?() }
  override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
  override func mouseDown(with event: NSEvent) {
    highlight(true)
    super.mouseDown(with: event)
    highlight(false)
  }
}
func glass(_ size: CGSize, radius: CGFloat = 22) -> (NSView, NSView) {
  let content = NSView(frame: CGRect(origin: .zero, size: size))
  if #available(macOS 26.0, *), !NSWorkspace.shared.accessibilityDisplayShouldReduceTransparency,
    !NSWorkspace.shared.accessibilityDisplayShouldIncreaseContrast
  {
    let effect = NSGlassEffectView(frame: content.frame)
    effect.style = .regular
    effect.cornerRadius = radius
    effect.contentView = content
    return (effect, content)
  }
  let effect = NSVisualEffectView(frame: content.frame)
  effect.material = .popover
  effect.state = .active
  effect.blendingMode = .behindWindow
  effect.wantsLayer = true
  effect.layer?.cornerRadius = radius
  effect.layer?.masksToBounds = true
  if NSWorkspace.shared.accessibilityDisplayShouldReduceTransparency {
    effect.material = .windowBackground
  }
  effect.addSubview(content)
  return (effect, content)
}

func copyItem(_ item: SavedItem, to pb: NSPasteboard) throws -> String {
  if item.kind != "file" {
    guard let text = item.text else { throw failure("这条收藏没有可复制的文字。") }
    pb.clearContents()
    guard pb.setString(text, forType: .string) else { throw failure("无法写入剪贴板。") }
    return "已复制。再双击仍可取回。"
  }
  guard FileManager.default.fileExists(atPath: item.path) else {
    throw failure("收藏文件已不在原位置，请在 Finder 中检查。")
  }
  let url = URL(fileURLWithPath: item.path)
  let writer = NSPasteboardItem()
  writer.setString(url.absoluteString, forType: .fileURL)
  var warning = ["png", "jpg", "jpeg", "webp", "heic", "tif", "tiff", "gif"].contains(
    url.pathExtension.lowercased())
  if let source = CGImageSourceCreateWithURL(url as CFURL, nil) {
    let info = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
    let w = info?[kCGImagePropertyPixelWidth] as? Double ?? 0
    let h = info?[kCGImagePropertyPixelHeight] as? Double ?? 0
    if w * h > 0 && w * h <= 40_000_000, let image = NSImage(contentsOf: url),
      let tiff = image.tiffRepresentation
    {
      warning = false
      writer.setData(tiff, forType: .tiff)
      if let bitmap = NSBitmapImageRep(data: tiff),
        let png = bitmap.representation(using: .png, properties: [:])
      {
        writer.setData(png, forType: .png)
      }
    } else {
      warning = true
    }
  }
  pb.clearContents()
  guard pb.writeObjects([writer]) else { throw failure("无法写入文件剪贴板。") }
  return warning ? "已复制文件；图片内容未能安全解码。" : "已复制，也可以把它拖出去。"
}
