import AppKit
import Carbon
import UniformTypeIdentifiers

struct HotKeySpec: Equatable {
  let code: UInt32
  let modifiers: UInt32
  init(_ value: String) throws {
    let parts = value.lowercased().split(separator: "+").map(String.init)
    let codes: [String: UInt32] = [
      "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11,
      "q": 12, "w": 13, "e": 14, "r": 15, "y": 16, "t": 17, "1": 18, "2": 19, "3": 20, "4": 21,
      "6": 22, "5": 23, "9": 25, "7": 26, "8": 28, "0": 29, "o": 31, "u": 32, "i": 34, "p": 35,
      "l": 37, "j": 38, "k": 40, "n": 45, "m": 46,
    ]
    guard let key = parts.last, let code = codes[key] else { throw failure("快捷键末尾须为一个字母或数字。") }
    var modifiers: UInt32 = 0
    for part in parts.dropLast() {
      switch part {
      case "ctrl": modifiers |= UInt32(controlKey)
      case "alt": modifiers |= UInt32(optionKey)
      case "cmd": modifiers |= UInt32(cmdKey)
      case "shift": modifiers |= UInt32(shiftKey)
      default: throw failure("修饰键使用 ctrl、alt、cmd、shift。")
      }
    }
    guard modifiers & UInt32(controlKey | optionKey | cmdKey) != 0 else {
      throw failure("全局快捷键至少需要 ctrl、alt 或 cmd。")
    }
    self.code = code
    self.modifiers = modifiers
  }
}
final class HotKeys {
  var refs: [EventHotKeyRef] = []
  var current: [String] = []
  var callback: (Int) -> Void
  var handler: EventHandlerRef?
  init(_ callback: @escaping (Int) -> Void) {
    self.callback = callback
    var event = EventTypeSpec(
      eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
    InstallEventHandler(
      GetApplicationEventTarget(),
      { _, event, data in
        guard let event, let data else { return OSStatus(eventNotHandledErr) }
        var id = EventHotKeyID()
        let status = GetEventParameter(
          event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil,
          MemoryLayout<EventHotKeyID>.size, nil, &id)
        if status == noErr, id.signature == 0x424f_4f50, id.id < 5 {
          Unmanaged<HotKeys>.fromOpaque(data).takeUnretainedValue().callback(Int(id.id))
          return noErr
        }
        return OSStatus(eventNotHandledErr)
      }, 1, &event, Unmanaged.passUnretained(self).toOpaque(), &handler)
  }
  deinit {
    refs.forEach { UnregisterEventHotKey($0) }
    if let handler { RemoveEventHandler(handler) }
  }
  func register(_ specs: [HotKeySpec]) -> Int? {
    for (index, spec) in specs.enumerated() {
      var ref: EventHotKeyRef?
      let status = RegisterEventHotKey(
        spec.code, spec.modifiers, EventHotKeyID(signature: 0x424f_4f50, id: UInt32(index)),
        GetApplicationEventTarget(), 0, &ref)
      guard status == noErr, let ref else { return index }
      refs.append(ref)
    }
    return nil
  }
  func replace(_ values: [String]) -> String? {
    do {
      let specs = try values.map(HotKeySpec.init)
      guard specs.count == 5 else { throw failure("需要五个快捷键。") }
      for i in specs.indices { if specs[..<i].contains(specs[i]) { throw failure("快捷键不能重复。") } }
      if values == current { return nil }
      let old = current
      refs.forEach { UnregisterEventHotKey($0) }
      refs = []
      if let index = register(specs) {
        refs.forEach { UnregisterEventHotKey($0) }
        refs = []
        let rollback = register((try? old.map(HotKeySpec.init)) ?? [])
        return "快捷键 \(values[index]) 注册失败或已被占用。\(rollback == nil ? "原设置已保留。":"原快捷键恢复失败，请重新设置。")"
      }
      current = values
      return nil
    } catch { return error.localizedDescription }
  }
}
final class SettingsController: NSObject {
  weak var owner: Companion?
  let window: NSWindow
  var names: [NSTextField] = []
  var symbols: [NSPopUpButton] = []
  var kinds: [NSPopUpButton] = []
  var values: [NSTextField] = []
  var keys: [NSTextField] = []
  var errorLabel: NSTextField!
  var shortcuts: [String] = []
  let bodySeams = NSButton(checkboxWithTitle: "显示身体分段线", target: nil, action: nil)
  init(owner: Companion) {
    self.owner = owner
    window = NSWindow(
      contentRect: CGRect(x: 0, y: 0, width: 580, height: 610), styleMask: [.titled, .closable],
      backing: .buffered, defer: false)
    super.init()
    window.title = "Boopi · 自定义按钮与快捷键"
    window.isReleasedWhenClosed = false
    window.center()
    let view = NSView(frame: window.contentView!.bounds)
    window.contentView = view
    func label(_ text: String, _ frame: CGRect) {
      let field = NSTextField(labelWithString: text)
      field.frame = frame
      view.addSubview(field)
    }
    label("让鼻子记住你的习惯", CGRect(x: 24, y: 560, width: 400, height: 26))
    for i in 0..<2 {
      let y = CGFloat(470 - i * 110)
      label("自选按钮 \(i+1)", CGRect(x: 24, y: y + 44, width: 120, height: 20))
      let name = NSTextField(frame: CGRect(x: 24, y: y + 12, width: 160, height: 26))
      name.setAccessibilityLabel("按钮 \(i+1) 名称")
      view.addSubview(name)
      names.append(name)
      let symbol = NSPopUpButton(frame: CGRect(x: 196, y: y + 12, width: 130, height: 26))
      symbol.addItems(withTitles: CustomAction.symbols)
      symbol.setAccessibilityLabel("按钮 \(i+1) 图标")
      view.addSubview(symbol)
      symbols.append(symbol)
      let kind = NSPopUpButton(frame: CGRect(x: 336, y: y + 12, width: 220, height: 26))
      kind.addItems(withTitles: CustomAction.labels)
      kind.tag = i
      kind.target = self
      kind.action = #selector(kindChanged)
      kind.setAccessibilityLabel("按钮 \(i+1) 功能")
      view.addSubview(kind)
      kinds.append(kind)
      let value = NSTextField(frame: CGRect(x: 24, y: y - 24, width: 430, height: 26))
      value.placeholderString = "网址、固定文字或选择的目标"
      value.setAccessibilityLabel("按钮 \(i+1) 目标")
      view.addSubview(value)
      values.append(value)
      let choose = NSButton(title: "选择…", target: self, action: #selector(chooseTarget))
      choose.tag = i
      choose.bezelStyle = .rounded
      choose.frame = CGRect(x: 466, y: y - 24, width: 90, height: 26)
      view.addSubview(choose)
    }
    label("全局快捷键", CGRect(x: 24, y: 306, width: 240, height: 24))
    label("格式：ctrl+alt+cmd+b；注册失败会保留原设置。", CGRect(x: 24, y: 283, width: 530, height: 20))
    for (i, title) in ["打开收藏", "快速取回", "收藏剪贴板", "自选按钮 1", "自选按钮 2"].enumerated() {
      let y = CGFloat(244 - i * 34)
      label(title, CGRect(x: 24, y: y, width: 160, height: 24))
      let field = NSTextField(frame: CGRect(x: 192, y: y, width: 364, height: 26))
      field.setAccessibilityLabel(title + "快捷键")
      view.addSubview(field)
      keys.append(field)
    }
    bodySeams.frame = CGRect(x: 24, y: 76, width: 240, height: 22)
    view.addSubview(bodySeams)
    errorLabel = NSTextField(wrappingLabelWithString: "")
    errorLabel.textColor = .systemRed
    errorLabel.font = .systemFont(ofSize: 11)
    errorLabel.frame = CGRect(x: 24, y: 42, width: 420, height: 30)
    view.addSubview(errorLabel)
    let save = NSButton(title: "保存", target: self, action: #selector(save))
    save.bezelStyle = .rounded
    save.keyEquivalent = "\r"
    save.frame = CGRect(x: 456, y: 24, width: 100, height: 32)
    view.addSubview(save)
    let reset = NSButton(title: "恢复默认", target: self, action: #selector(reset))
    reset.bezelStyle = .rounded
    reset.frame = CGRect(x: 24, y: 16, width: 110, height: 30)
    view.addSubview(reset)
  }
  func fill(_ settings: InteractionSettings) {
    for i in 0..<2 {
      let action = settings.actions[i]
      names[i].stringValue = action.name
      symbols[i].selectItem(withTitle: action.symbol)
      kinds[i].selectItem(at: CustomAction.kinds.firstIndex(of: action.kind) ?? 5)
      values[i].stringValue = action.value
      configureTarget(i)
    }
    for i in 0..<5 { keys[i].stringValue = settings.hotkeys[i] }
    bodySeams.state = settings.showBodySeams ? .on : .off
    errorLabel.stringValue = ""
  }
  func show() {
    guard let owner else { return }
    fill(owner.settings)
    NSApp.activate(ignoringOtherApps: true)
    window.makeKeyAndOrderFront(nil)
  }
  @objc func reset() { fill(InteractionSettings()) }
  func configureTarget(_ i: Int) {
    let kind = CustomAction.kinds[kinds[i].indexOfSelectedItem]
    values[i].isEditable = ["url", "text"].contains(kind)
    values[i].isEnabled = kind != "collect"
    values[i].placeholderString = kind == "collect" ? "使用时读取剪贴板，不在后台监听" : "网址、固定文字或选择的目标"
  }
  @objc func kindChanged(_ sender: NSPopUpButton) {
    values[sender.tag].stringValue = ""
    configureTarget(sender.tag)
  }
  @objc func chooseTarget(_ sender: NSButton) {
    let i = sender.tag
    let kind = CustomAction.kinds[kinds[i].indexOfSelectedItem]
    if kind == "app" || kind == "folder" {
      let panel = NSOpenPanel()
      panel.canChooseDirectories = kind == "folder"
      panel.canChooseFiles = true
      panel.allowsMultipleSelection = false
      if kind == "app" {
        panel.allowedContentTypes = [.applicationBundle]
        panel.directoryURL = URL(fileURLWithPath: "/Applications")
      }
      panel.beginSheetModal(for: window) { [weak self] result in
        if result == .OK, let url = panel.url { self?.values[i].stringValue = url.path }
      }
    } else if kind == "shortcut" {
      errorLabel.stringValue = "正在读取快捷指令…"
      DispatchQueue.global(qos: .userInitiated).async {
        let task = Process()
        task.executableURL = URL(fileURLWithPath: "/usr/bin/shortcuts")
        task.arguments = ["list"]
        let pipe = Pipe()
        task.standardOutput = pipe
        task.standardError = FileHandle.nullDevice
        do {
          try task.run()
          let data = pipe.fileHandleForReading.readDataToEndOfFile()
          task.waitUntilExit()
          let list = String(decoding: data, as: UTF8.self).split(separator: "\n").map(String.init)
          DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            self.errorLabel.stringValue = ""
            guard task.terminationStatus == 0, !list.isEmpty else {
              self.errorLabel.stringValue = "没有可选快捷指令，请先在快捷指令应用中创建。"
              return
            }
            let menu = NSMenu()
            for value in list {
              let item = NSMenuItem(
                title: value, action: #selector(self.shortcutChosen), keyEquivalent: "")
              item.target = self
              item.representedObject = ["slot": i, "value": value]
              menu.addItem(item)
            }
            menu.popUp(positioning: nil, at: CGPoint(x: 0, y: sender.bounds.height), in: sender)
          }
        } catch {
          DispatchQueue.main.async { [weak self] in
            self?.errorLabel.stringValue = error.localizedDescription
          }
        }
      }
    } else {
      window.makeFirstResponder(values[i])
    }
  }
  @objc func shortcutChosen(_ sender: NSMenuItem) {
    guard let data = sender.representedObject as? [String: Any], let i = data["slot"] as? Int,
      let value = data["value"] as? String
    else { return }
    values[i].stringValue = value
  }
  @objc func save() {
    guard let owner else { return }
    var settings = owner.settings
    var actions: [CustomAction] = []
    for i in 0..<2 {
      let name = names[i].stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
      let kind = CustomAction.kinds[kinds[i].indexOfSelectedItem]
      let value = values[i].stringValue
      guard !name.isEmpty, name.count <= 16 else {
        errorLabel.stringValue = "按钮名称需要 1–16 个字符。"
        return
      }
      if kind == "url" {
        guard let url = URL(string: value), ["http", "https"].contains(url.scheme ?? ""),
          url.host != nil
        else {
          errorLabel.stringValue = "请输入有效的 HTTP(S) 网址。"
          return
        }
      }
      if ["app", "folder"].contains(kind), !(kind == "folder" && value.isEmpty),
        !FileManager.default.fileExists(atPath: value)
      {
        errorLabel.stringValue = "目标不存在，请重新选择。"
        return
      }
      if ["text", "shortcut", "app"].contains(kind), value.isEmpty {
        errorLabel.stringValue = "请填写文字或选择目标。"
        return
      }
      actions.append(
        CustomAction(
          name: name, symbol: symbols[i].titleOfSelectedItem ?? "star", kind: kind, value: value))
    }
    let hotkeys = keys.map { $0.stringValue.lowercased().replacingOccurrences(of: " ", with: "") }
    if let error = owner.hotkeys.replace(hotkeys) {
      errorLabel.stringValue = error
      return
    }
    settings.showBodySeams = bodySeams.state == .on
    settings.actions = actions
    settings.hotkeys = hotkeys
    do {
      try owner.persistSettings(settings)
      owner.collapse()
      owner.pet.needsDisplay = true
      window.orderOut(nil)
      owner.showToast("自选按钮和快捷键已保存。")
    } catch {
      _ = owner.hotkeys.replace(owner.settings.hotkeys)
      errorLabel.stringValue = error.localizedDescription
    }
  }
}
