import Cocoa
import WebKit
import CoreGraphics
import CoreImage

private struct DisplayPanelAssignment: Codable {
    var identifier: String
    var name: String
    var panel: Int
}

private final class DisplayPanelWindow: NSWindowController {
    let content = WKWebView()
    let picker = NSPopUpButton(frame: .zero, pullsDown: false)

    init(frame: NSRect, names: [String]) {
        let window = NSWindow(contentRect: frame,
                              styleMask: [.titled, .closable, .miniaturizable, .resizable],
                              backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.title = "Elite Cockpit Panel"
        window.minSize = NSSize(width: 480, height: 320)
        super.init(window: window)
        let accessory = NSTitlebarAccessoryViewController()
        accessory.layoutAttribute = .right
        picker.addItems(withTitles: names.map { $0.capitalized })
        picker.sizeToFit()
        let size = picker.frame.size
        let holder = NSView(frame: NSRect(x: 0, y: 0, width: size.width + 16, height: size.height))
        picker.frame.origin = NSPoint(x: 4, y: 0)
        holder.addSubview(picker)
        accessory.view = holder
        window.addTitlebarAccessoryViewController(accessory)
        window.contentView = content
    }

    required init?(coder: NSCoder) { nil }

    @objc func reloadPage() { content.reload() }
}

final class Cockpit: NSObject, NSApplicationDelegate, WKNavigationDelegate, NSWindowDelegate {
    var window: NSWindow!
    var web: WKWebView!
    var views: [Int: WKWebView] = [:]
    var webHost: NSView!
    var railButtons: [NSButton] = []
    var selected = 0
    var service: Process?
    var logHandle: FileHandle?
    var displayMenu: NSMenu!
    var touchService: Process?
    var touchLogHandle: FileHandle?
    var touchURL: URL?
    var touchToken: String?
    var touchMenu: NSMenu!
    private let panelAssignmentKey = "EliteCockpit.displayPanelAssignments.v1"
    private let textScaleKey = "EliteCockpit.textScale.v1"
    private var textScale: Double = 1.0
    private var viewMenu: NSMenu!
    private var displayAssignments: [String: DisplayPanelAssignment] = [:]
    private var displayWindows: [String: DisplayPanelWindow] = [:]
    private var serviceReady = false
    private var serviceRestarting = false
    private var shuttingDown = false
    let panelNames = ["NOW", "COMMAND", "JOURNEY", "EXPLORER", "OPERATIONS", "NAVIGATION", "SHIP SYSTEMS", "TRADE DESK", "CONTROLS", "HAULER", "COLONY", "EXOBIOLOGY", "FIRST DISCOVERY"]
    let planningStart = 9
    let displayPreference = "EliteCockpit.preferredDisplay"
    let home = FileManager.default.homeDirectoryForCurrentUser
    let urls = ["http://127.0.0.1:3300/now.html", "http://127.0.0.1:3300/cockpit.html", "http://127.0.0.1:3300/journey.html", "http://127.0.0.1:3300/explorer.html", "http://127.0.0.1:3300/operations.html", "http://127.0.0.1:3300/atlas.html", "http://127.0.0.1:3300/ship-systems.html", "http://127.0.0.1:3300/market.html", "http://127.0.0.1:3300/controls.html", "http://127.0.0.1:3300/hauler.html", "http://127.0.0.1:3300/colony.html", "http://127.0.0.1:3300/exobio.html", "http://127.0.0.1:3300/discovery.html"]
    func applicationDidFinishLaunching(_ notification: Notification) {
        let menu = NSMenu(); let appMenu = NSMenu(); let item = NSMenuItem(); item.submenu = appMenu; menu.addItem(item)
        let reloadItem = appMenu.addItem(withTitle: "Reload Current Panel", action: #selector(reloadPage), keyEquivalent: "r")
        reloadItem.target = self
        let serviceItem = appMenu.addItem(withTitle: "Reload Data Service", action: #selector(restartDataService), keyEquivalent: "")
        serviceItem.target = self
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "Quit Elite Cockpit", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        // Standard editing commands, so Copy, Paste and Select All work inside the panels.
        let editMenu = NSMenu(title: "Edit")
        editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
        editMenu.addItem(NSMenuItem.separator())
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        let editItem = NSMenuItem(title: "Edit", action: nil, keyEquivalent: "")
        editItem.submenu = editMenu
        menu.addItem(editItem)
        displayMenu = NSMenu(title: "Display")
        let displayItem = NSMenuItem(title: "Display", action: nil, keyEquivalent: "")
        displayItem.submenu = displayMenu
        menu.addItem(displayItem)
        viewMenu = NSMenu(title: "View")
        let viewItem = NSMenuItem(title: "View", action: nil, keyEquivalent: "")
        viewItem.submenu = viewMenu
        menu.addItem(viewItem)
        touchMenu = NSMenu(title: "iPad Touch")
        let touchItem = NSMenuItem(title: "iPad Touch", action: nil, keyEquivalent: "")
        touchItem.submenu = touchMenu
        menu.addItem(touchItem)
        NSApp.mainMenu = menu
        let savedScale = UserDefaults.standard.double(forKey: textScaleKey)
        textScale = savedScale >= 0.8 && savedScale <= 1.8 ? savedScale : 1.0
        rebuildViewMenu()
        restoreDisplayAssignments()
        rebuildDisplayMenu()
        rebuildTouchMenu()
        NotificationCenter.default.addObserver(self, selector: #selector(displayChanged), name: NSApplication.didChangeScreenParametersNotification, object: nil)
        startDataService()
        let screen = preferredScreen()
        let frame = screen.visibleFrame.insetBy(dx: 12, dy: 12)
        window = NSWindow(contentRect: frame, styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        window.title = "Elite Cockpit"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.backgroundColor = NSColor(red: 0.025, green: 0.065, blue: 0.10, alpha: 1)
        window.setFrame(frame, display: true)
        let content = NSView(); content.wantsLayer = true; window.contentView = content
        let rail = NSView(); rail.wantsLayer = true; rail.layer?.backgroundColor = NSColor(red: 0.035, green: 0.095, blue: 0.14, alpha: 1).cgColor; rail.translatesAutoresizingMaskIntoConstraints = false
        let divider = NSView(); divider.wantsLayer = true; divider.layer?.backgroundColor = NSColor(red: 0.23, green: 0.46, blue: 0.52, alpha: 1).cgColor; divider.translatesAutoresizingMaskIntoConstraints = false
        webHost = NSView(); webHost.translatesAutoresizingMaskIntoConstraints = false
        content.addSubview(rail); content.addSubview(divider); content.addSubview(webHost)
        NSLayoutConstraint.activate([rail.topAnchor.constraint(equalTo: content.topAnchor),rail.bottomAnchor.constraint(equalTo: content.bottomAnchor),rail.leadingAnchor.constraint(equalTo: content.leadingAnchor),rail.widthAnchor.constraint(equalToConstant: 178),divider.topAnchor.constraint(equalTo: content.topAnchor),divider.bottomAnchor.constraint(equalTo: content.bottomAnchor),divider.leadingAnchor.constraint(equalTo: rail.trailingAnchor),divider.widthAnchor.constraint(equalToConstant: 1),webHost.topAnchor.constraint(equalTo: content.topAnchor),webHost.bottomAnchor.constraint(equalTo: content.bottomAnchor),webHost.leadingAnchor.constraint(equalTo: divider.trailingAnchor),webHost.trailingAnchor.constraint(equalTo: content.trailingAnchor)])
        let mast = NSTextField(labelWithString: "E L I T E")
        mast.font = NSFont.monospacedSystemFont(ofSize: 15, weight: .bold)
        mast.textColor = NSColor(red: 0.46, green: 0.92, blue: 0.93, alpha: 1)
        mast.translatesAutoresizingMaskIntoConstraints = false
        rail.addSubview(mast)
        let sub = NSTextField(labelWithString: "C O M M A N D  /  0 1")
        sub.font = NSFont.monospacedSystemFont(ofSize: 9, weight: .regular)
        sub.textColor = NSColor(red: 0.55, green: 0.72, blue: 0.78, alpha: 1)
        sub.translatesAutoresizingMaskIntoConstraints = false
        rail.addSubview(sub)
        NSLayoutConstraint.activate([mast.topAnchor.constraint(equalTo: rail.topAnchor, constant: 65),mast.leadingAnchor.constraint(equalTo: rail.leadingAnchor, constant: 20),sub.topAnchor.constraint(equalTo: mast.bottomAnchor, constant: 4),sub.leadingAnchor.constraint(equalTo: mast.leadingAnchor)])
        for (index, name) in panelNames.enumerated() {
            let button = NSButton(title: name, target: self, action: #selector(selectTab(_:)))
            button.tag = index
            button.isBordered = false
            button.alignment = .left
            button.wantsLayer = true
            button.layer?.cornerRadius = 4
            button.translatesAutoresizingMaskIntoConstraints = false
            rail.addSubview(button)
            NSLayoutConstraint.activate([button.topAnchor.constraint(equalTo: rail.topAnchor, constant: CGFloat(132 + index * 47 + (index >= planningStart ? 26 : 0))),button.leadingAnchor.constraint(equalTo: rail.leadingAnchor, constant: 10),button.trailingAnchor.constraint(equalTo: rail.trailingAnchor, constant: -10),button.heightAnchor.constraint(equalToConstant: 43)])
            railButtons.append(button)
        }
        let planningLabel = NSTextField(labelWithString: "PLANNING")
        planningLabel.font = NSFont.monospacedSystemFont(ofSize: 9, weight: .medium)
        planningLabel.textColor = NSColor(red: 0.53, green: 0.73, blue: 0.78, alpha: 1)
        planningLabel.translatesAutoresizingMaskIntoConstraints = false
        rail.addSubview(planningLabel)
        NSLayoutConstraint.activate([planningLabel.topAnchor.constraint(equalTo: rail.topAnchor, constant: CGFloat(132 + planningStart * 47 + 8)),planningLabel.leadingAnchor.constraint(equalTo: rail.leadingAnchor, constant: 20)])
        let touchLabel = NSTextField(labelWithString: "LINKED DEVICE")
        touchLabel.font = NSFont.monospacedSystemFont(ofSize: 9, weight: .medium)
        touchLabel.textColor = NSColor(red: 0.53, green: 0.73, blue: 0.78, alpha: 1)
        touchLabel.translatesAutoresizingMaskIntoConstraints = false
        rail.addSubview(touchLabel)
        let touchButton = NSButton(title: "iPad Touch  ↗", target: self, action: #selector(startTouch))
        touchButton.isBordered = false
        touchButton.alignment = .left
        touchButton.attributedTitle = NSAttributedString(string: "iPad Touch  ↗", attributes: [.font: NSFont.monospacedSystemFont(ofSize: 11, weight: .bold), .foregroundColor: NSColor(red: 0.74, green: 0.98, blue: 0.94, alpha: 1)])
        touchButton.wantsLayer = true
        touchButton.layer?.cornerRadius = 4
        touchButton.layer?.backgroundColor = NSColor(red: 0.08, green: 0.25, blue: 0.27, alpha: 1).cgColor
        touchButton.translatesAutoresizingMaskIntoConstraints = false
        rail.addSubview(touchButton)
        NSLayoutConstraint.activate([touchLabel.topAnchor.constraint(equalTo: rail.topAnchor, constant: CGFloat(132 + panelNames.count * 47 + 38)),touchLabel.leadingAnchor.constraint(equalTo: rail.leadingAnchor, constant: 20),touchButton.topAnchor.constraint(equalTo: rail.topAnchor, constant: CGFloat(132 + panelNames.count * 47 + 58)),touchButton.leadingAnchor.constraint(equalTo: rail.leadingAnchor, constant: 10),touchButton.trailingAnchor.constraint(equalTo: rail.trailingAnchor, constant: -10),touchButton.heightAnchor.constraint(equalToConstant: 45)])
        let footer = NSTextField(labelWithString: "LOCAL JOURNAL  /  LIVE DATA")
        footer.font = NSFont.monospacedSystemFont(ofSize: 9, weight: .regular)
        footer.textColor = NSColor(red: 0.52, green: 0.68, blue: 0.75, alpha: 1)
        footer.translatesAutoresizingMaskIntoConstraints = false
        rail.addSubview(footer)
        NSLayoutConstraint.activate([footer.leadingAnchor.constraint(equalTo: rail.leadingAnchor, constant: 15),footer.bottomAnchor.constraint(equalTo: rail.bottomAnchor, constant: -21)])
        styleRail()
        window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true)
        rebuildDisplayMenu()
        waitForService(attempt: 0)
    }
    private func startDataService() {
        let support = home.appendingPathComponent("Library/Application Support/Elite Cockpit")
        let process = Process()
        process.executableURL = home.appendingPathComponent(".local/share/fnm/node-versions/v24.20.0/installation/bin/node")
        process.currentDirectoryURL = support.appendingPathComponent("icarus")
        process.arguments = ["src/service/main.js", "--port", "3300", "--save-game-dir", home.appendingPathComponent("Library/Application Support/Highball/bottles/play/drive_c/users/ian/Saved Games/Frontier Developments/Elite Dangerous").path]
        let log = support.appendingPathComponent("service.log")
        FileManager.default.createFile(atPath: log.path, contents: nil)
        if let handle = try? FileHandle(forWritingTo: log) {
            _ = try? handle.seekToEnd()
            logHandle = handle
        }
        process.standardOutput = logHandle
        process.standardError = logHandle
        do { try process.run(); service = process }
        catch { service = nil; NSLog("Companion service failed: %@", error.localizedDescription) }
    }
    @objc private func restartDataService() {
        guard serviceReady && !serviceRestarting && !shuttingDown else { return }
        serviceRestarting = true
        serviceReady = false
        if let running = service, running.isRunning {
            running.terminationHandler = { [weak self] _ in
                DispatchQueue.main.async { self?.finishDataServiceRestart() }
            }
            running.terminate()
        } else {
            finishDataServiceRestart()
        }
    }
    private func finishDataServiceRestart() {
        guard !shuttingDown else { return }
        service = nil
        try? logHandle?.close(); logHandle = nil
        startDataService()
        waitForServiceReload(attempt: 0)
    }
    private func waitForServiceReload(attempt: Int) {
        URLSession.shared.dataTask(with: URL(string: "http://127.0.0.1:3300/cockpit/state")!) { _, response, _ in
            DispatchQueue.main.async {
                guard !self.shuttingDown else { return }
                if (response as? HTTPURLResponse)?.statusCode == 200 {
                    self.serviceReady = true
                    self.serviceRestarting = false
                    for view in self.views.values { view.reload() }
                    for panel in self.displayWindows.values { panel.reloadPage() }
                    self.reconcileDisplayWindows()
                } else if attempt < 20 {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.waitForServiceReload(attempt: attempt + 1) }
                } else {
                    self.serviceRestarting = false
                    let alert = NSAlert()
                    alert.messageText = "Cockpit data service could not reload"
                    alert.informativeText = "The iPad panel is still paired. Quit and reopen Elite Cockpit to retry; details are in service.log."
                    alert.runModal()
                }
            }
        }.resume()
    }
    func screenMatchesPreference(_ screen: NSScreen, _ preference: String) -> Bool {
        let name = screen.localizedName
        if preference.localizedCaseInsensitiveCompare("iPad") == .orderedSame {
            return name.localizedCaseInsensitiveContains("iPad") || name.localizedCaseInsensitiveContains("Sidecar")
        }
        return name.localizedCaseInsensitiveContains(preference)
    }
    func preferredScreen() -> NSScreen {
        let preference = UserDefaults.standard.string(forKey: displayPreference) ?? "ASUS"
        let all = NSScreen.screens
        let available = all.filter { !hasDedicatedPanel($0) }
        let external = available.filter { !isBuiltIn($0) }
        let candidates = external.isEmpty ? available : external
        return available.first(where: { screenMatchesPreference($0, preference) })
            ?? candidates.first(where: { $0.localizedName.localizedCaseInsensitiveContains("ASUS") })
            ?? candidates.first ?? NSScreen.main ?? all[0]
    }
    func rebuildDisplayMenu() {
        displayMenu.removeAllItems()
        displayMenu.autoenablesItems = false
        for screen in NSScreen.screens {
            let item = NSMenuItem(title: "Move to \(screen.localizedName)", action: #selector(moveToDisplay(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = displayIdentifier(screen)
            item.state = window?.screen == screen ? .on : .off
            item.isEnabled = !hasDedicatedPanel(screen)
            displayMenu.addItem(item)
        }
        displayMenu.addItem(.separator())
        let automatic = NSMenuItem(title: "Use iPad when connected", action: #selector(preferIPad), keyEquivalent: "")
        automatic.target = self
        automatic.state = UserDefaults.standard.string(forKey: displayPreference) == "iPad" ? .on : .off
        automatic.isEnabled = true
        displayMenu.addItem(automatic)
        displayMenu.addItem(.separator())
        let allocation = NSMenuItem(title: "Dedicated Panels", action: nil, keyEquivalent: "")
        let displays = NSMenu(title: "Dedicated Panels")
        displays.autoenablesItems = false
        for screen in NSScreen.screens {
            let identifier = displayIdentifier(screen)
            let current = assignment(for: screen)?.panel
            let display = NSMenuItem(title: screen.localizedName, action: nil, keyEquivalent: "")
            let panels = NSMenu(title: screen.localizedName)
            panels.autoenablesItems = false
            let remove = NSMenuItem(title: "No dedicated panel", action: #selector(changeDedicatedPanel(_:)), keyEquivalent: "")
            remove.target = self; remove.representedObject = identifier; remove.tag = -1
            remove.state = current == nil ? .on : .off
            panels.addItem(remove)
            panels.addItem(.separator())
            for (index, name) in panelNames.enumerated() {
                let option = NSMenuItem(title: name.capitalized, action: #selector(changeDedicatedPanel(_:)), keyEquivalent: "")
                option.target = self; option.representedObject = identifier; option.tag = index
                option.state = current == index ? .on : .off
                panels.addItem(option)
            }
            display.submenu = panels
            displays.addItem(display)
        }
        let disconnected = displayAssignments.values.filter { screen(for: $0) == nil }
        if !disconnected.isEmpty {
            displays.addItem(.separator())
            for saved in disconnected.sorted(by: { $0.name < $1.name }) {
                let forget = NSMenuItem(title: "Forget offline panel: \(saved.name)", action: #selector(forgetOfflinePanel(_:)), keyEquivalent: "")
                forget.target = self
                forget.representedObject = saved.identifier
                displays.addItem(forget)
            }
        }
        allocation.submenu = displays
        displayMenu.addItem(allocation)
        displayMenu.addItem(.separator())
        let toggle = NSMenuItem(title: window?.isVisible == true ? "Hide Main Cockpit" : "Show Main Cockpit",
                                action: #selector(toggleMainCockpit), keyEquivalent: "")
        toggle.target = self
        displayMenu.addItem(toggle)
    }
    private func rebuildViewMenu() {
        viewMenu.removeAllItems()
        let larger = viewMenu.addItem(withTitle: "Larger Text", action: #selector(largerText), keyEquivalent: "+")
        larger.target = self; larger.keyEquivalentModifierMask = [.command]
        let smaller = viewMenu.addItem(withTitle: "Smaller Text", action: #selector(smallerText), keyEquivalent: "-")
        smaller.target = self; smaller.keyEquivalentModifierMask = [.command]
        let reset = viewMenu.addItem(withTitle: "Reset Text Size", action: #selector(resetTextSize), keyEquivalent: "0")
        reset.target = self; reset.keyEquivalentModifierMask = [.command]
        viewMenu.addItem(NSMenuItem.separator())
        let current = viewMenu.addItem(withTitle: "Current Size: \(Int((textScale * 100).rounded()))%", action: nil, keyEquivalent: "")
        current.isEnabled = false
    }
    private func setTextScale(_ value: Double) {
        textScale = min(1.8, max(0.8, (value * 10).rounded() / 10))
        UserDefaults.standard.set(textScale, forKey: textScaleKey)
        for view in views.values { view.pageZoom = textScale }
        for panel in displayWindows.values { panel.content.pageZoom = textScale }
        rebuildViewMenu()
    }
    @objc private func largerText() { setTextScale(textScale + 0.1) }
    @objc private func smallerText() { setTextScale(textScale - 0.1) }
    @objc private func resetTextSize() { setTextScale(1.0) }
    func rebuildTouchMenu() {
        touchMenu.removeAllItems()
        let running = touchService?.isRunning == true
        let enable = touchMenu.addItem(withTitle: "Enable Phone and iPad Touch Panel", action: #selector(startTouch), keyEquivalent: "")
        enable.target = self; enable.isEnabled = !running
        let copy = touchMenu.addItem(withTitle: "Show Pairing QR Code", action: #selector(showTouchLink), keyEquivalent: "")
        copy.target = self; copy.isEnabled = running
        let stop = touchMenu.addItem(withTitle: "Stop Phone and iPad Touch Panel", action: #selector(stopTouch), keyEquivalent: "")
        stop.target = self; stop.isEnabled = running
    }
    func wifiAddress() -> String? {
        let process = Process(); process.executableURL = URL(fileURLWithPath: "/usr/sbin/ipconfig")
        process.arguments = ["getifaddr", "en0"]
        let pipe = Pipe(); process.standardOutput = pipe; process.standardError = Pipe()
        do { try process.run(); process.waitUntilExit() } catch { return nil }
        guard process.terminationStatus == 0 else { return nil }
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        let address = String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines)
        return address?.isEmpty == false ? address : nil
    }
    @objc func startTouch() {
        if touchService?.isRunning == true { showTouchLink(); return }
        guard let address = wifiAddress() else {
            let alert = NSAlert(); alert.messageText = "Wi-Fi address unavailable"; alert.informativeText = "Connect the Mac and iPad to the same local network, then enable the touch panel."; alert.runModal(); return
        }
        let token = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased() + UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
        let support = home.appendingPathComponent("Library/Application Support/Elite Cockpit")
        let process = Process(); process.executableURL = home.appendingPathComponent(".local/share/fnm/node-versions/v24.20.0/installation/bin/node")
        process.currentDirectoryURL = support.appendingPathComponent("icarus")
        process.arguments = ["src/service/ipad-gateway.js", "--host", address, "--port", "3332"]
        let input = Pipe(); process.standardInput = input
        let log = support.appendingPathComponent("ipad-touch.log")
        FileManager.default.createFile(atPath: log.path, contents: nil)
        touchLogHandle = try? FileHandle(forWritingTo: log); process.standardOutput = touchLogHandle; process.standardError = touchLogHandle
        do { try process.run() } catch {
            let alert = NSAlert(); alert.messageText = "iPad panel could not start"; alert.informativeText = error.localizedDescription; alert.runModal(); return
        }
        input.fileHandleForWriting.write(Data((token + "\n").utf8))
        try? input.fileHandleForWriting.close()
        touchService = process; touchToken = token
        touchURL = URL(string: "http://\(address):3332/pair/\(token)")
        rebuildTouchMenu()
        waitForTouch(attempt: 0)
    }
    func waitForTouch(attempt: Int) {
        guard let url = touchURL, let token = touchToken else { return }
        var request = URLRequest(url: URL(string: "http://\(url.host!):3332/health")!)
        request.setValue(token, forHTTPHeaderField: "X-Elite-Touch-Health")
        URLSession.shared.dataTask(with: request) { _, response, _ in
            DispatchQueue.main.async {
                if (response as? HTTPURLResponse)?.statusCode == 200 { self.showTouchLink() }
                else if attempt < 12 && self.touchService?.isRunning == true { DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { self.waitForTouch(attempt: attempt + 1) } }
                else { self.stopTouch(); let alert = NSAlert(); alert.messageText = "iPad panel could not start"; alert.informativeText = "Port 3332 or the local network may be unavailable. Check ipad-touch.log in Elite Cockpit application support."; alert.runModal() }
            }
        }.resume()
    }
    // A QR code of the pairing link, so a phone or tablet camera can open it without any pasting.
    static func qrImage(_ text: String, side: CGFloat) -> NSImage? {
        guard let filter = CIFilter(name: "CIQRCodeGenerator") else { return nil }
        filter.setValue(Data(text.utf8), forKey: "inputMessage"); filter.setValue("M", forKey: "inputCorrectionLevel")
        guard let code = filter.outputImage, code.extent.width > 0 else { return nil }
        let scale = max(1, floor(side / code.extent.width))
        let rep = NSCIImageRep(ciImage: code.transformed(by: CGAffineTransform(scaleX: scale, y: scale)))
        let image = NSImage(size: rep.size); image.addRepresentation(rep); return image
    }
    @objc func showTouchLink() {
        guard touchService?.isRunning == true, let url = touchURL else { return }
        let alert = NSAlert(); alert.messageText = "Open Elite Touch on a phone or iPad"
        alert.informativeText = "Point the device's camera at this code and open the link it shows. The device must be on the same Wi-Fi network as this Mac. On an iPad running Sidecar, Sidecar pauses while Safari is open.\n\nThe code is a key to this cockpit, so show it only to your own devices. It stops working when the touch panel stops or Elite Cockpit closes."
        if let code = Cockpit.qrImage(url.absoluteString, side: 232) {
            // The white margin is part of the code: cameras need it to find the edges.
            let frame = NSView(frame: NSRect(x: 0, y: 0, width: 264, height: 264)); frame.wantsLayer = true; frame.layer?.backgroundColor = NSColor.white.cgColor
            let view = NSImageView(frame: NSRect(x: (264 - code.size.width) / 2, y: (264 - code.size.height) / 2, width: code.size.width, height: code.size.height))
            view.image = code; view.imageScaling = .scaleNone; view.setAccessibilityLabel("QR code of the pairing link")
            frame.addSubview(view); alert.accessoryView = frame
        }
        alert.addButton(withTitle: "Close"); alert.addButton(withTitle: "Copy Link Instead")
        if alert.runModal() == .alertSecondButtonReturn { NSPasteboard.general.clearContents(); NSPasteboard.general.setString(url.absoluteString, forType: .string) }
    }
    @objc func stopTouch() {
        if touchService?.isRunning == true { touchService?.terminate() }
        touchService = nil; touchURL = nil; touchToken = nil
        try? touchLogHandle?.close(); touchLogHandle = nil
        rebuildTouchMenu()
    }

    @objc private func toggleMainCockpit() {
        guard let window else { return }
        if window.isVisible {
            window.orderOut(nil)
        } else {
            if window.isMiniaturized { window.deminiaturize(nil) }
            window.makeKeyAndOrderFront(nil)
        }
        rebuildDisplayMenu()
    }

    func moveWindow(to screen: NSScreen) {
        let frame = screen.visibleFrame.insetBy(dx: 12, dy: 12)
        window.setFrame(frame, display: true, animate: false)
        rebuildDisplayMenu()
    }
    @objc func moveToDisplay(_ sender: NSMenuItem) {
        guard let identifier = sender.representedObject as? String,
              let screen = NSScreen.screens.first(where: { displayIdentifier($0) == identifier }),
              !hasDedicatedPanel(screen) else { return }
        UserDefaults.standard.set(screen.localizedName, forKey: displayPreference)
        moveWindow(to: screen)
    }
    @objc func preferIPad() {
        UserDefaults.standard.set("iPad", forKey: displayPreference)
        if let screen = NSScreen.screens.first(where: { screenMatchesPreference($0, "iPad") && !hasDedicatedPanel($0) }) { moveWindow(to: screen) }
        rebuildDisplayMenu()
    }
    @objc func displayChanged() {
        guard window != nil else { return }
        let unallocated = NSScreen.screens.filter { !hasDedicatedPanel($0) }
        if !unallocated.isEmpty, window.screen != preferredScreen() { moveWindow(to: preferredScreen()) }
        reconcileDisplayWindows()
        rebuildDisplayMenu()
    }

    private func displayNumber(_ screen: NSScreen) -> CGDirectDisplayID? {
        (screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value
    }

    private func isBuiltIn(_ screen: NSScreen) -> Bool {
        guard let number = displayNumber(screen) else { return false }
        return CGDisplayIsBuiltin(number) != 0
    }

    private func displayIdentifier(_ screen: NSScreen) -> String {
        if let number = displayNumber(screen) {
            if let uuid = CGDisplayCreateUUIDFromDisplayID(number)?.takeRetainedValue() {
                return CFUUIDCreateString(nil, uuid) as String
            }
            return "number:\(number)"
        }
        return "name:\(screen.localizedName)"
    }

    private func screen(for assignment: DisplayPanelAssignment) -> NSScreen? {
        let all = NSScreen.screens
        if let exact = all.first(where: { displayIdentifier($0) == assignment.identifier }) { return exact }
        // Sidecar can use a new display UUID after reconnect. Avoid ambiguous same-model displays.
        let nameMatches = all.filter { $0.localizedName == assignment.name }
        let assignmentsForName = displayAssignments.values.filter { $0.name == assignment.name }
        return nameMatches.count == 1 && assignmentsForName.count == 1 ? nameMatches.first : nil
    }

    private func assignment(for screen: NSScreen) -> DisplayPanelAssignment? {
        if let exact = displayAssignments[displayIdentifier(screen)] { return exact }
        return displayAssignments.values.first { self.screen(for: $0) == screen }
    }

    private func hasDedicatedPanel(_ screen: NSScreen) -> Bool { assignment(for: screen) != nil }

    private func restoreDisplayAssignments() {
        guard let data = UserDefaults.standard.data(forKey: panelAssignmentKey),
              let records = try? JSONDecoder().decode([DisplayPanelAssignment].self, from: data) else { return }
        for entry in records where panelNames.indices.contains(entry.panel) {
            displayAssignments[entry.identifier] = entry
        }
    }

    private func persistDisplayAssignments() {
        let records = displayAssignments.values.sorted { $0.identifier < $1.identifier }
        if let data = try? JSONEncoder().encode(records) {
            UserDefaults.standard.set(data, forKey: panelAssignmentKey)
        }
    }

    @objc private func changeDedicatedPanel(_ sender: NSMenuItem) {
        guard let identifier = sender.representedObject as? String,
              let screen = NSScreen.screens.first(where: { displayIdentifier($0) == identifier }) else { return }
        if sender.tag == -1 {
            if let current = assignment(for: screen) { removeAssignment(current.identifier) }
        } else if panelNames.indices.contains(sender.tag) {
            let key = assignment(for: screen)?.identifier ?? identifier
            displayAssignments[key] = DisplayPanelAssignment(identifier: key, name: screen.localizedName, panel: sender.tag)
            persistDisplayAssignments()
            if let currentScreen = window.screen, hasDedicatedPanel(currentScreen),
               NSScreen.screens.contains(where: { !hasDedicatedPanel($0) }) {
                moveWindow(to: preferredScreen())
            }
            reconcileDisplayWindows()
            displayWindows[key]?.window?.makeKeyAndOrderFront(nil)
        }
        rebuildDisplayMenu()
    }

    @objc private func forgetOfflinePanel(_ sender: NSMenuItem) {
        guard let key = sender.representedObject as? String else { return }
        removeAssignment(key)
        rebuildDisplayMenu()
    }

    private func removeAssignment(_ key: String) {
        displayAssignments.removeValue(forKey: key)
        if let removed = displayWindows.removeValue(forKey: key) {
            removed.window?.delegate = nil
            removed.window?.close()
        }
        persistDisplayAssignments()
    }

    private func reconcileDisplayWindows() {
        guard serviceReady else { return }
        for (key, record) in displayAssignments {
            guard let screen = screen(for: record) else {
                // Free inactive web views and polling while their display is disconnected.
                if let detached = displayWindows.removeValue(forKey: key) {
                    detached.window?.delegate = nil
                    detached.window?.close()
                }
                continue
            }
            let frame = screen.visibleFrame.insetBy(dx: 12, dy: 12)
            let detached: DisplayPanelWindow
            if let current = displayWindows[key] {
                detached = current
                if detached.window?.screen != screen { detached.window?.setFrame(frame, display: true) }
            } else {
                detached = DisplayPanelWindow(frame: frame, names: panelNames)
                detached.content.pageZoom = textScale
                detached.window?.setFrame(frame, display: true)
                detached.window?.delegate = self
                detached.picker.target = self
                detached.picker.action = #selector(switchFloatingPanel(_:))
                displayWindows[key] = detached
            }
            renderPanel(record.panel, in: detached)
            if detached.window?.isVisible == false { detached.window?.orderFront(nil) }
        }
    }

    private func renderPanel(_ index: Int, in detached: DisplayPanelWindow) {
        detached.picker.selectItem(at: index)
        detached.window?.title = "Elite Cockpit • \(panelNames[index].capitalized)"
        guard let url = URL(string: urls[index]), detached.content.url != url else { return }
        detached.content.load(URLRequest(url: url))
    }

    @objc private func switchFloatingPanel(_ sender: NSPopUpButton) {
        guard let (key, detached) = displayWindows.first(where: { $0.value.picker === sender }),
              var record = displayAssignments[key], panelNames.indices.contains(sender.indexOfSelectedItem) else { return }
        record.panel = sender.indexOfSelectedItem
        displayAssignments[key] = record
        persistDisplayAssignments()
        renderPanel(record.panel, in: detached)
        rebuildDisplayMenu()
    }

    func windowWillClose(_ notification: Notification) {
        guard let closing = notification.object as? NSWindow,
              let key = displayWindows.first(where: { $0.value.window === closing })?.key else { return }
        displayWindows.removeValue(forKey: key)
        displayAssignments.removeValue(forKey: key)
        persistDisplayAssignments()
        rebuildDisplayMenu()
    }
    func waitForService(attempt: Int) {
        URLSession.shared.dataTask(with: URL(string: "http://127.0.0.1:3300/cockpit/state")!) { _, response, _ in
            DispatchQueue.main.async {
                if (response as? HTTPURLResponse)?.statusCode == 200 {
                    self.serviceReady = true
                    self.showTab(0)
                    self.reconcileDisplayWindows()
                }
                else if attempt < 20 { DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.waitForService(attempt: attempt + 1) } }
                else { self.showTab(0); self.web.loadHTMLString("<h1>Elite Cockpit could not start</h1><p>Quit and reopen the app. Details are in Library/Application Support/Elite Cockpit/service.log.</p>", baseURL: nil) }
            }
        }.resume()
    }
    func styleRail() {
        for (index, button) in railButtons.enumerated() {
            let active = index == selected
            let color = active ? NSColor(red: 0.72, green: 0.99, blue: 1, alpha: 1) : NSColor(red: 0.65, green: 0.78, blue: 0.84, alpha: 1)
            button.attributedTitle = NSAttributedString(string: String(format: "%02d   %@", index + 1, panelNames[index]), attributes: [.font: NSFont.monospacedSystemFont(ofSize: 11, weight: active ? .bold : .medium), .foregroundColor: color])
            button.layer?.backgroundColor = active ? NSColor(red: 0.08, green: 0.25, blue: 0.32, alpha: 1).cgColor : NSColor.clear.cgColor
        }
    }
    func showTab(_ index: Int, requestURL: URL? = nil) {
        selected = index
        styleRail()
        for view in views.values { view.isHidden = true }
        if let existing = views[index] {
            web = existing
            existing.isHidden = false
            let home = requestURL ?? URL(string: urls[index])!
            if existing.url != home { existing.load(URLRequest(url: home)) }
            return
        }
        let view = WKWebView(); view.navigationDelegate = self; view.translatesAutoresizingMaskIntoConstraints = false; view.pageZoom = textScale
        webHost.addSubview(view)
        NSLayoutConstraint.activate([view.topAnchor.constraint(equalTo: webHost.topAnchor),view.bottomAnchor.constraint(equalTo: webHost.bottomAnchor),view.leadingAnchor.constraint(equalTo: webHost.leadingAnchor),view.trailingAnchor.constraint(equalTo: webHost.trailingAnchor)])
        views[index] = view; web = view
        view.load(URLRequest(url: requestURL ?? URL(string: urls[index])!))
    }
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard navigationAction.navigationType == .linkActivated,
              let url = navigationAction.request.url,
              url.host == "127.0.0.1", url.port == 3300,
              let index = urls.firstIndex(where: { URL(string: $0)?.path == url.path }),
              index != selected,
              views.values.contains(where: { $0 === webView }) else {
            decisionHandler(.allow)
            return
        }
        decisionHandler(.cancel)
        showTab(index, requestURL: url)
    }
    @objc func selectTab(_ sender: NSButton) { showTab(sender.tag) }
    @objc func reloadPage() {
        if let detached = displayWindows.values.first(where: { $0.window === NSApp.keyWindow }) {
            detached.reloadPage()
        } else { web?.reload() }
    }
    func applicationWillTerminate(_ notification: Notification) { shuttingDown = true; stopTouch(); if service?.isRunning == true { service?.terminate() }; try? logHandle?.close() }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}
let app = NSApplication.shared
let delegate = Cockpit()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
