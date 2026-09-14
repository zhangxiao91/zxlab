import AppKit

struct SavedItem: Codable {
  let id: String
  let name: String
  let kind: String
  let createdAt: Double
  let bytes: UInt64
  let text: String?
  let path: String
}
struct CustomAction: Codable, Equatable {
  var name: String
  var symbol: String
  var kind: String
  var value: String
  static let defaults = [
    CustomAction(name: "收下剪贴板", symbol: "clipboard", kind: "collect", value: ""),
    CustomAction(name: "收纳文件夹", symbol: "folder", kind: "folder", value: ""),
  ]
  static let kinds = ["url", "app", "folder", "shortcut", "text", "collect"]
  static let labels = ["打开网址", "打开应用", "打开文件或文件夹", "运行快捷指令", "复制固定文字", "收藏剪贴板"]
  static let symbols = [
    "link", "app", "folder", "bolt", "doc.on.doc", "clipboard", "star", "heart", "magnifyingglass",
    "tray",
  ]
}
struct InteractionSettings: Codable {
  var actions: [CustomAction] = CustomAction.defaults
  var hotkeys: [String] = [
    "ctrl+alt+cmd+b", "ctrl+alt+cmd+r", "ctrl+alt+cmd+s", "ctrl+alt+cmd+1", "ctrl+alt+cmd+2",
  ]
  var showBodySeams = false
  var anchorX: Double?
  var anchorY: Double?
  init() {}
  enum CodingKeys: String, CodingKey { case actions, hotkeys, anchorX, anchorY, showBodySeams }
  init(from decoder: Decoder) throws {
    let values = try decoder.container(keyedBy: CodingKeys.self)
    let a = try values.decodeIfPresent([CustomAction].self, forKey: .actions)
    if let a, a.count == 2 { actions = a }
    let h = try values.decodeIfPresent([String].self, forKey: .hotkeys)
    if let h, h.count == 5 { hotkeys = h }
    showBodySeams = try values.decodeIfPresent(Bool.self, forKey: .showBodySeams) ?? false
    anchorX = try values.decodeIfPresent(Double.self, forKey: .anchorX)
    anchorY = try values.decodeIfPresent(Double.self, forKey: .anchorY)
  }
}
struct PanelGeometry {
  // Only auxiliary windows are clamped. The pet's foot never participates.
  static func place(size: CGSize, near anchor: CGPoint, screen: CGRect) -> CGRect {
    let above = anchor.y + 12
    let y = above + size.height <= screen.maxY ? above : anchor.y - size.height - 12
    return CGRect(
      x: min(
        max(anchor.x - size.width / 2, screen.minX + 8),
        max(screen.minX + 8, screen.maxX - size.width - 8)),
      y: min(max(y, screen.minY + 8), max(screen.minY + 8, screen.maxY - size.height - 8)),
      width: size.width, height: size.height)
  }
}
struct SpringValue {
  var value: Double = 0
  var velocity: Double = 0
  var target: Double = 0
  mutating func step(_ dt: Double, response: Double = 0.32) {
    let omega = 2 * Double.pi / response
    // Exact critically damped solution preserves velocity when target changes.
    let displacement = value - target
    let decay = exp(-omega * dt)
    let c = velocity + omega * displacement
    value = target + (displacement + c * dt) * decay
    velocity = (velocity - omega * c * dt) * decay
    if abs(value - target) < 0.0001 && abs(velocity) < 0.0001 {
      value = target
      velocity = 0
    }
  }
}
