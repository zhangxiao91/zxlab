import AppKit
import ImageIO

final class Companion: NSObject, NSSearchFieldDelegate, NSTableViewDataSource, NSTableViewDelegate {
  let root: String
  let settingsURL: URL
  var settings: InteractionSettings
  var scale: CGFloat
  var foot: CGPoint
  let petWindow: FloatingPanel
  var pet: PetView!
  var menu: FloatingPanel?
  var shelf: FloatingPanel?
  var retrieval: FloatingPanel?
  var toast: FloatingPanel?
  var settingsWindow: SettingsController?
  var hotkeys: HotKeys!
  var items: [SavedItem] = []
  var filtered: [SavedItem] = []
  var table: NSTableView?
  var emptyLabel: NSTextField?
  var search: NSSearchField?
  var pinned = false
  var saving = false
  var hoverJob: DispatchWorkItem?
  var menuSpring = SpringValue()
  var menuTimer: Timer?
  var lastTick: Double = 0
  var menuFrames: [CGRect] = []
  var menuViews: [NSView] = []
  var menuButtons: [ActionButton] = []
  var retrievalView: FileDragView?
  var menuAnchor: CGPoint = .zero
  var monitors: [Any] = []
  var quiet = false
  var idleTimer: Timer?
  init(_ config: [String: Any]) {
    root = config["root"] as? String ?? ""
    settingsURL = URL(fileURLWithPath: config["config"] as? String ?? "").appendingPathComponent(
      "interactions.json")
    settings =
      (try? JSONDecoder().decode(InteractionSettings.self, from: Data(contentsOf: settingsURL)))
      ?? InteractionSettings()
    scale = ["small": 0.68, "medium": 0.82, "large": 1.0][config["size"] as? String ?? "medium"]!
    let screen = NSScreen.main?.visibleFrame ?? CGRect(x: 0, y: 0, width: 1440, height: 900)
    let legacy = (config["legacyWindow"] as? UInt).flatMap(UnsafeRawPointer.init(bitPattern:)).map {
      Unmanaged<NSWindow>.fromOpaque($0).takeUnretainedValue().frame
    }
    foot = CGPoint(
      x: settings.anchorX ?? legacy?.midX ?? screen.maxX - 112,
      y: settings.anchorY ?? legacy?.minY ?? screen.minY + 32)
    petWindow = FloatingPanel(size: CGSize(width: 192 * scale, height: 320 * scale), title: "Boopi")
    super.init()
    let image =
      NSImage(contentsOfFile: config["atlas"] as? String ?? "")
      ?? NSImage(size: CGSize(width: 1536, height: 2288))
    pet = PetView(atlas: image, owner: self)
    pet.frame = CGRect(origin: .zero, size: petWindow.frame.size)
    petWindow.contentView = pet
    moveFoot(foot)
    petWindow.orderFrontRegardless()
    hotkeys = HotKeys { [weak self] index in
      self?.action(["collection", "retrieve", "collect", "slot0", "slot1"][index])
    }
    if let error = hotkeys.replace(settings.hotkeys) { showToast(error) }
    // Mouse-only monitors: no keystroke surveillance, no Accessibility permission.
    if let monitor = NSEvent.addGlobalMonitorForEvents(
      matching: [.mouseMoved, .leftMouseDragged, .rightMouseDragged],
      handler: { [weak self] _ in self?.trackMouse() })
    {
      monitors.append(monitor)
    }
    if let monitor = NSEvent.addLocalMonitorForEvents(
      matching: [.mouseMoved, .leftMouseDragged, .keyDown],
      handler: { [weak self] event in
        guard let self else { return event }
        if event.type == .keyDown && self.key(event) { return nil }
        self.trackMouse()
        return event
      })
    {
      monitors.append(monitor)
    }
    NotificationCenter.default.addObserver(
      forName: NSApplication.didChangeScreenParametersNotification, object: nil, queue: .main
    ) { [weak self] _ in
      guard let self else { return }
      self.moveFoot(self.foot)
      self.collapse()
    }
    NSWorkspace.shared.notificationCenter.addObserver(
      forName: NSWorkspace.accessibilityDisplayOptionsDidChangeNotification, object: nil,
      queue: .main
    ) { [weak self] _ in self?.collapse() }
    idleTimer = Timer.scheduledTimer(withTimeInterval: 0.36, repeats: true) { [weak self] _ in
      guard let self, !self.quiet, self.menu == nil, self.retrieval == nil, !self.saving,
        !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
      else { return }
      self.pet.idleFrame = (self.pet.idleFrame + 1) % 6
      self.pet.needsDisplay = true
    }
    quiet = config["quiet"] as? Bool ?? false
    installMenus()
    trackMouse()
  }

  func installMenus() {
    let root = NSMenuItem(title: "收藏", action: nil, keyEquivalent: "")
    let menu = NSMenu(title: "收藏")
    for (index, pair) in [
      ("打开收藏", ""), ("搜索收藏", "f"), ("快速取回", "r"), ("收藏剪贴板", ""), ("自定义按钮与快捷键…", ","),
    ].enumerated() {
      let item = NSMenuItem(title: pair.0, action: #selector(menuAction), keyEquivalent: pair.1)
      item.tag = index
      item.target = self
      menu.addItem(item)
    }
    root.submenu = menu
    NSApp.mainMenu?.addItem(root)
  }
  @objc func menuAction(_ sender: NSMenuItem) {
    action(["collection", "search", "retrieve", "collect", "settings"][sender.tag])
  }
  var screen: CGRect {
    (NSScreen.screens.first { $0.visibleFrame.contains(foot) } ?? NSScreen.main)?.visibleFrame
      ?? .zero
  }
  var nosePoint: CGPoint {
    CGPoint(x: foot.x, y: foot.y + (208 - 91 + pet.extensionSpring.value) * scale)
  }
  func moveFoot(_ proposed: CGPoint) {
    let screens = NSScreen.screens
    let visible =
      (screens.first { $0.frame.contains(proposed) }
      ?? screens.min {
        hypot($0.frame.midX - proposed.x, $0.frame.midY - proposed.y)
          < hypot($1.frame.midX - proposed.x, $1.frame.midY - proposed.y)
      })?.visibleFrame ?? screen
    foot = CGPoint(
      x: min(max(proposed.x, visible.minX + 96 * scale), visible.maxX - 96 * scale),
      y: min(max(proposed.y, visible.minY), visible.maxY - 208 * scale))
    petWindow.setFrame(
      CGRect(x: foot.x - 96 * scale, y: foot.y, width: 192 * scale, height: 320 * scale),
      display: true)
  }
  func persistAnchor() {
    settings.anchorX = foot.x
    settings.anchorY = foot.y
    do { try persistSettings(settings) } catch { showToast(error.localizedDescription) }
  }
  func persistSettings(_ value: InteractionSettings) throws {
    try FileManager.default.createDirectory(
      at: settingsURL.deletingLastPathComponent(), withIntermediateDirectories: true)
    try JSONEncoder().encode(value).write(to: settingsURL, options: .atomic)
    settings = value
  }
  func trackMouse() {
    let point = NSEvent.mouseLocation
    let p = CGPoint(x: (point.x - (foot.x - 96 * scale)) / scale, y: (point.y - foot.y) / scale)
    let body = CGRect(x: 9, y: 2, width: 174, height: 205 + pet.extensionSpring.value)
    petWindow.ignoresMouseEvents =
      !(NSBezierPath(ovalIn: body).contains(p)
      || CGRect(x: 40, y: 0, width: 112, height: 24).contains(p))
    if let menu {
      let local = CGPoint(x: point.x - menu.frame.minX, y: point.y - menu.frame.minY)
      menu.ignoresMouseEvents = !menuViews.contains {
        $0.alphaValue > 0.1 && $0.frame.contains(local)
      }
    }
    if !pinned, menu != nil, menuSpring.target == 1 {
      let bridge = petWindow.frame.union(menu!.frame).insetBy(dx: -8, dy: -8)
      if !bridge.contains(point) { hideMenu() }
    }
  }
  func cancelHover() {
    hoverJob?.cancel()
    hoverJob = nil
  }
  func hoverMenu(_ enter: Bool) {
    cancelHover()
    guard !saving, retrieval == nil else { return }
    if enter {
      let job = DispatchWorkItem { [weak self] in self?.showMenu() }
      hoverJob = job
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.18, execute: job)
    }
  }
  func toggleMenu() {
    cancelHover()
    if pinned {
      collapse()
    } else {
      pinned = true
      showMenu()
    }
  }
  func showMenu() {
    guard !saving, retrieval == nil else { return }
    pet.idleFrame = 0
    pet.needsDisplay = true
    if menu == nil {
      let destination = PanelGeometry.place(
        size: CGSize(width: 278, height: 140), near: nosePoint, screen: screen)
      // Include the source in the panel so returning buttons are never clipped at its edge.
      let travelFrame = destination.union(
        CGRect(x: nosePoint.x - 24, y: nosePoint.y - 24, width: 48, height: 48))
      let offset = CGPoint(
        x: destination.minX - travelFrame.minX, y: destination.minY - travelFrame.minY)
      let panel = FloatingPanel(size: travelFrame.size, title: "Boopi 快捷菜单")
      let host: NSView
      if #available(macOS 26.0, *) {
        let container = NSGlassEffectContainerView(
          frame: CGRect(origin: .zero, size: panel.frame.size))
        container.spacing = 0
        host = NSView(frame: container.bounds)
        container.contentView = host
        panel.contentView = container
      } else {
        host = NSView(frame: CGRect(origin: .zero, size: panel.frame.size))
        panel.contentView = host
      }
      let labels = ["最近", "收藏", "搜索"] + settings.actions.map(\.name)
      let symbols = ["clock", "tray.full", "magnifyingglass"] + settings.actions.map(\.symbol)
      menuFrames = []
      menuViews = []
      menuButtons = []
      for index in 0..<5 {
        let destinationRect =
          index < 3
          ? CGRect(x: CGFloat(index) * 88 + 11, y: 64, width: 80, height: 68)
          : CGRect(x: CGFloat(index - 3) * 130 + 13, y: 8, width: 122, height: 42)
        let rect = destinationRect.offsetBy(dx: offset.x, dy: offset.y)
        let (surface, content) = glass(rect.size, radius: index < 3 ? 23 : 18, clear: true)
        let button = ActionButton(labels[index], symbol: symbols[index]) { [weak self] in
          self?.action(["recent", "collection", "search", "slot0", "slot1"][index])
        }
        if index >= 3 {
          button.imagePosition = .imageLeading
          button.font = .systemFont(ofSize: 11, weight: .medium)
        }
        button.frame = CGRect(origin: .zero, size: rect.size)
        content.addSubview(button)
        host.addSubview(surface)
        menuFrames.append(rect)
        menuViews.append(surface)
        menuButtons.append(button)
      }
      panel.setFrame(travelFrame, display: true)
      menuAnchor = CGPoint(x: nosePoint.x - panel.frame.minX, y: nosePoint.y - panel.frame.minY)
      menu = panel
      menuSpring = SpringValue(value: 0, velocity: 0, target: 1)
      petWindow.addChildWindow(panel, ordered: .above)
      renderMenu()
      panel.orderFrontRegardless()
    }
    menuSpring.target = 1
    animateMenu()
  }
  func hideMenu() {
    cancelHover()
    pinned = false
    menuSpring.target = 0
    animateMenu()
  }
  func animateMenu() {
    if NSWorkspace.shared.accessibilityDisplayShouldReduceMotion {
      menuSpring.value = menuSpring.target
      renderMenu()
      return
    }
    guard menuTimer == nil else { return }
    lastTick = ProcessInfo.processInfo.systemUptime
    menuTimer = Timer.scheduledTimer(withTimeInterval: 1 / 60, repeats: true) { [weak self] _ in
      guard let self else { return }
      let now = ProcessInfo.processInfo.systemUptime
      self.menuSpring.step(min(now - self.lastTick, 0.05))
      self.lastTick = now
      self.renderMenu()
      if self.menuSpring.value == self.menuSpring.target {
        self.menuTimer?.invalidate()
        self.menuTimer = nil
      }
    }
  }
  func renderMenu() {
    let p = min(1, max(0, menuSpring.value))
    for (view, rect) in zip(menuViews, menuFrames) {
      let size = CGSize(width: rect.width * (0.2 + 0.8 * p), height: rect.height * (0.2 + 0.8 * p))
      view.frame = CGRect(
        x: menuAnchor.x + (rect.midX - menuAnchor.x) * p - size.width / 2,
        y: menuAnchor.y + (rect.midY - menuAnchor.y) * p - size.height / 2, width: size.width,
        height: size.height)
      // Scale the complete button, including its label, about the same source.
      // Merely resizing frame leaves fixed-size subviews gathered off-centre.
      view.bounds = CGRect(origin: .zero, size: rect.size)
      view.alphaValue = p * p
    }
    if p == 0 && menuSpring.target == 0 {
      if let menu {
        petWindow.removeChildWindow(menu)
        menu.orderOut(nil)
      }
      menu = nil
      menuViews = []
      menuButtons = []
    }
  }
  func collapse() {
    hideMenu()
    if let shelf { petWindow.removeChildWindow(shelf) }
    shelf?.orderOut(nil)
    shelf = nil
    retrieval?.orderOut(nil)
    retrieval = nil
    retrievalView = nil
    pet.animate(stretch: 0, nose: 1)
  }
  func action(_ action: String) {
    switch action {
    case "toggle":
      if petWindow.isVisible {
        collapse()
        petWindow.orderOut(nil)
      } else {
        petWindow.orderFrontRegardless()
        trackMouse()
      }
    case "settings": openSettings()
    case "retrieve": quickRetrieve()
    case "collect": collect(.general)
    case "slot0": execute(settings.actions[0])
    case "slot1": execute(settings.actions[1])
    case "recent", "collection", "search": showCollection(action)
    case "quiet": quiet.toggle()
    case "size-small", "size-medium", "size-large":
      collapse()
      scale = ["size-small": 0.68, "size-medium": 0.82, "size-large": 1][action]!
      moveFoot(foot)
      pet.updateZones()
      pet.needsDisplay = true
    default: break
    }
  }
  func loadItems() throws {
    let response = try request(["op": "list"])
    let data = try JSONSerialization.data(withJSONObject: response["items"] ?? [])
    items = try JSONDecoder().decode([SavedItem].self, from: data)
  }
  func quickRetrieve() {
    if retrieval != nil {
      collapse()
      return
    }
    do {
      try loadItems()
      guard let latest = items.first else {
        showToast("鼻子里还空着。")
        return
      }
      try copy(latest)
      if latest.kind == "file" { showRetrieval(latest) }
    } catch { showToast(error.localizedDescription) }
  }
  func icon(_ item: SavedItem) -> NSImage {
    guard let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: item.path) as CFURL, nil),
      let cg = CGImageSourceCreateThumbnailAtIndex(
        source, 0,
        [
          kCGImageSourceCreateThumbnailFromImageAlways: true,
          kCGImageSourceThumbnailMaxPixelSize: 180,
        ] as CFDictionary)
    else { return NSWorkspace.shared.icon(forFile: item.path) }
    return NSImage(cgImage: cg, size: .zero)
  }
  func copy(_ item: SavedItem) throws { showToast(try copyItem(item, to: .general)) }
  func showRetrieval(_ item: SavedItem) {
    hideMenu()
    if let shelf { petWindow.removeChildWindow(shelf) }
    shelf?.orderOut(nil)
    shelf = nil
    pet.idleFrame = 0
    let panel = FloatingPanel(size: CGSize(width: 124, height: 60), title: "Boopi 文件取回")
    let (surface, content) = glass(panel.frame.size, radius: 18)
    let drag = FileDragView(item: item, icon: icon(item), owner: self)
    content.addSubview(drag)
    panel.contentView = surface
    retrieval = panel
    retrievalView = drag
    pet.animate(stretch: min(72, max(0, (screen.maxY - foot.y) / scale - 208)), nose: 1.18)
    positionRetrieval()
    panel.orderFrontRegardless()
  }
  func positionRetrieval() {
    guard let panel = retrieval else { return }
    let wanted = CGRect(
      x: min(max(foot.x - 62, screen.minX + 4), screen.maxX - 128),
      y: min(max(nosePoint.y - 76, screen.minY + 4), screen.maxY - 64), width: 124, height: 60)
    panel.setFrame(wanted, display: true)
  }
  func collect(_ board: NSPasteboard) {
    guard !saving else {
      showToast("上一件还在收好，请稍等。")
      return
    }
    var inputs: [[String: Any]] = []
    var cleanup: [URL] = []
    if let urls = board.readObjects(
      forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL], !urls.isEmpty
    {
      inputs = urls.map { ["op": "store", "path": $0.path] }
      pet.swallowImage = NSWorkspace.shared.icon(forFile: urls[0].path)
    } else if let text = board.string(forType: .URL) ?? board.string(forType: .string),
      !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    {
      inputs = [["op": "store", "text": text]]
      pet.swallowImage = NSImage(systemSymbolName: "doc.text", accessibilityDescription: nil)
    } else if let data = board.data(forType: .png) ?? board.data(forType: .tiff) {
      do {
        let temp = FileManager.default.temporaryDirectory.appendingPathComponent(
          "boopi-\(UUID().uuidString).png")
        guard data.count <= 256 * 1024 * 1024,
          let source = CGImageSourceCreateWithData(data as CFData, nil),
          let info = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
          let width = info[kCGImagePropertyPixelWidth] as? Double,
          let height = info[kCGImagePropertyPixelHeight] as? Double,
          width > 0, height > 0, width * height <= 40_000_000,
          let rep = NSBitmapImageRep(data: data),
          let png = rep.representation(using: .png, properties: [:])
        else { throw failure("无法读取这张图片。") }
        try png.write(to: temp)
        cleanup = [temp]
        inputs = [["op": "store", "path": temp.path]]
        pet.swallowImage = NSImage(data: png)
      } catch {
        showToast(error.localizedDescription)
        pet.animate(nose: 1)
        return
      }
    }
    guard !inputs.isEmpty else {
      showToast("没有收到可保存的文件、图片、文字或链接。")
      pet.animate(nose: 1)
      return
    }
    saving = true
    hideMenu()
    pet.swallowSpring.value = 0
    pet.swallowSpring.velocity = 0
    pet.animate(nose: 1.3, swallow: 1)
    showToast("正在收好…", sticky: true)
    let payloads = inputs
    let temporary = cleanup
    DispatchQueue.global(qos: .userInitiated).async {
      var saved = 0
      var errors: [String] = []
      for input in payloads {
        do {
          _ = try request(input)
          saved += 1
        } catch { errors.append(error.localizedDescription) }
      }
      temporary.forEach { try? FileManager.default.removeItem(at: $0) }
      let count = saved
      let error = errors.first
      DispatchQueue.main.async { [weak self] in
        guard let self else { return }
        self.saving = false
        self.pet.animate(nose: 1)
        if let error {
          self.pet.animate(swallow: 0)
          self.showToast("已收好 \(count) 项；\(error)")
        } else {
          self.showToast("收好了，\(count) 项。双击肚子取回。")
        }
        if self.shelf != nil { self.showCollection("collection") }
      }
    }
  }
  func showToast(_ message: String, sticky: Bool = false) {
    toast?.orderOut(nil)
    let panel = FloatingPanel(size: CGSize(width: 280, height: 54), title: "Boopi 提示")
    let (surface, content) = glass(panel.frame.size, radius: 16)
    let label = NSTextField(wrappingLabelWithString: message)
    label.font = .systemFont(ofSize: 12)
    label.frame = CGRect(x: 12, y: 8, width: 256, height: 38)
    label.alignment = .center
    content.addSubview(label)
    panel.contentView = surface
    panel.ignoresMouseEvents = true
    let right = foot.x + 96 * scale + 12
    let sideX =
      right + panel.frame.width <= screen.maxX - 8
      ? right : foot.x - 96 * scale - 12 - panel.frame.width
    panel.setFrame(
      CGRect(
        x: max(screen.minX + 8, sideX),
        y: min(max(foot.y + 85 * scale, screen.minY + 8), screen.maxY - panel.frame.height - 8),
        width: panel.frame.width, height: panel.frame.height), display: true)
    panel.orderFrontRegardless()
    toast = panel
    if !sticky {
      DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self, weak panel] in
        panel?.orderOut(nil)
        if self?.toast === panel { self?.toast = nil }
      }
    }
  }
  func showCollection(_ mode: String) {
    do { try loadItems() } catch {
      showToast(error.localizedDescription)
      return
    }
    pinned = true
    hideMenu()
    retrieval?.orderOut(nil)
    retrieval = nil
    retrievalView = nil
    pet.animate(stretch: 0, nose: 1)
    if let shelf { petWindow.removeChildWindow(shelf) }
    shelf?.orderOut(nil)
    let panel = FloatingPanel(size: CGSize(width: 340, height: 330), title: "Boopi 收藏")
    let (surface, content) = glass(panel.frame.size)
    let heading = NSTextField(labelWithString: mode == "recent" ? "最近收好的" : "鼻子里的收藏")
    heading.font = .systemFont(ofSize: 17, weight: .semibold)
    heading.frame = CGRect(x: 18, y: 286, width: 260, height: 26)
    content.addSubview(heading)
    let close = ActionButton("", symbol: "xmark") { [weak self] in self?.collapse() }
    close.setAccessibilityLabel("关闭收藏")
    close.frame = CGRect(x: 300, y: 286, width: 26, height: 26)
    content.addSubview(close)
    let field = NSSearchField(frame: CGRect(x: 16, y: 244, width: 308, height: 30))
    field.placeholderString = "名称、文字或链接"
    field.delegate = self
    field.target = self
    field.action = #selector(filterItems)
    content.addSubview(field)
    search = field
    let scroll = NSScrollView(frame: CGRect(x: 12, y: 52, width: 316, height: 180))
    scroll.hasVerticalScroller = true
    scroll.drawsBackground = false
    let table = NSTableView(frame: scroll.bounds)
    let column = NSTableColumn(identifier: NSUserInterfaceItemIdentifier("item"))
    column.width = 310
    table.addTableColumn(column)
    table.headerView = nil
    table.rowHeight = 44
    table.backgroundColor = .clear
    table.dataSource = self
    table.delegate = self
    table.target = self
    table.doubleAction = #selector(copySelected)
    scroll.documentView = table
    content.addSubview(scroll)
    let empty = NSTextField(wrappingLabelWithString: "鼻子里还空着。拖入文件或收藏剪贴板试试。")
    empty.alignment = .center
    empty.textColor = .secondaryLabelColor
    empty.frame = CGRect(x: 36, y: 130, width: 268, height: 52)
    content.addSubview(empty)
    emptyLabel = empty
    self.table = table
    filtered = mode == "recent" ? Array(items.prefix(1)) : items
    emptyLabel?.isHidden = !filtered.isEmpty
    table.reloadData()
    if !filtered.isEmpty {
      table.selectRowIndexes(IndexSet(integer: 0), byExtendingSelection: false)
    }
    for (i, pair) in [("复制", "doc.on.doc"), ("取回文件", "arrow.down.doc"), ("打开链接", "arrow.up.right")]
      .enumerated()
    {
      let button = ActionButton(pair.0, symbol: pair.1) { [weak self] in self?.selectedAction(i) }
      button.imagePosition = .imageLeading
      button.frame = CGRect(x: 12 + CGFloat(i) * 105, y: 10, width: 102, height: 32)
      content.addSubview(button)
    }
    panel.contentView = surface
    panel.setFrame(
      PanelGeometry.place(size: panel.frame.size, near: nosePoint, screen: screen), display: true)
    shelf = panel
    petWindow.addChildWindow(panel, ordered: .above)
    panel.orderFrontRegardless()
    // Collection navigation may become key on a direct click; hovering never does.
    panel.allowsKeyboard = true
    if mode == "search" {
      panel.makeKey()
      panel.makeFirstResponder(field)
    }
  }
  @objc func filterItems() {
    let q = search?.stringValue.lowercased() ?? ""
    filtered =
      q.isEmpty ? items : items.filter { ($0.name + ($0.text ?? "")).lowercased().contains(q) }
    emptyLabel?.stringValue = q.isEmpty ? "鼻子里还空着。拖入文件或收藏剪贴板试试。" : "没有匹配的收藏。"
    emptyLabel?.isHidden = !filtered.isEmpty
    table?.reloadData()
    if !filtered.isEmpty {
      table?.selectRowIndexes(IndexSet(integer: 0), byExtendingSelection: false)
    }
  }
  func controlTextDidChange(_ notification: Notification) { filterItems() }
  func numberOfRows(in tableView: NSTableView) -> Int { filtered.count }
  func tableView(_ tableView: NSTableView, viewFor tableColumn: NSTableColumn?, row: Int) -> NSView?
  {
    let item = filtered[row]
    let cell = NSTableCellView(frame: CGRect(x: 0, y: 0, width: 310, height: 44))
    let label = NSTextField(labelWithString: item.name)
    label.lineBreakMode = .byTruncatingMiddle
    label.font = .systemFont(ofSize: 12, weight: .medium)
    label.frame = CGRect(x: 36, y: 13, width: 270, height: 20)
    cell.addSubview(label)
    cell.textField = label
    let image = NSImageView(frame: CGRect(x: 4, y: 9, width: 26, height: 26))
    image.image =
      item.kind == "file"
      ? icon(item)
      : NSImage(
        systemSymbolName: item.kind == "link" ? "link" : "doc.text", accessibilityDescription: nil)
    cell.addSubview(image)
    return cell
  }
  @objc func copySelected() { selectedAction(0) }
  func selectedAction(_ index: Int) {
    guard let row = table?.selectedRow, row >= 0, row < filtered.count else { return }
    let item = filtered[row]
    do {
      switch index {
      case 0: try copy(item)
      case 1:
        if item.kind == "file" {
          try copy(item)
          showRetrieval(item)
        } else {
          NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: item.path)])
        }
      default:
        if item.kind == "link", let text = item.text, let url = URL(string: text),
          ["http", "https"].contains(url.scheme ?? "")
        {
          NSWorkspace.shared.open(url)
        }
      }
    } catch { showToast(error.localizedDescription) }
  }
  func key(_ event: NSEvent) -> Bool {
    if event.keyCode == 53 {
      collapse()
      return true
    }
    let cmd = event.modifierFlags.contains(.command)
    if cmd, event.charactersIgnoringModifiers == "f" {
      showCollection("search")
      return true
    }
    if cmd, event.charactersIgnoringModifiers == "c",
      !(NSApp.keyWindow?.firstResponder is NSTextView)
    {
      copySelected()
      return true
    }
    return false
  }
  func execute(_ action: CustomAction) {
    do {
      switch action.kind {
      case "collect": collect(.general)
      case "text":
        guard !action.value.isEmpty else { throw failure("先在自定义设置中填写文字。") }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(action.value, forType: .string)
        showToast("已复制 \(action.name)。")
      case "url":
        guard let url = URL(string: action.value), ["http", "https"].contains(url.scheme ?? ""),
          url.host != nil
        else { throw failure("请在设置中选择有效的 HTTP(S) 网址。") }
        NSWorkspace.shared.open(url)
      case "app", "folder":
        let path = action.value.isEmpty && action.kind == "folder" ? root : action.value
        guard FileManager.default.fileExists(atPath: path) else {
          throw failure("目标已失效，请在自定义设置中重新选择。")
        }
        NSWorkspace.shared.open(URL(fileURLWithPath: path))
      case "shortcut":
        guard !action.value.isEmpty else { throw failure("请先选择一个快捷指令。") }
        let task = Process()
        task.executableURL = URL(fileURLWithPath: "/usr/bin/shortcuts")
        task.arguments = ["run", action.value]
        task.standardOutput = FileHandle.nullDevice
        task.standardError = FileHandle.nullDevice
        task.terminationHandler = { [weak self] process in
          if process.terminationStatus != 0 {
            DispatchQueue.main.async { self?.showToast("快捷指令未完成，请检查它是否仍然存在及其权限。") }
          }
        }
        try task.run()
      default: throw failure("未知自选动作，请重新设置。")
      }
    } catch { showToast(error.localizedDescription) }
  }
  func openSettings() {
    if settingsWindow == nil { settingsWindow = SettingsController(owner: self) }
    settingsWindow?.show()
  }
}
