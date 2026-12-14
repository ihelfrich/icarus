// gameview: captures the Elite Dangerous window, and only that window, as a stream of small JPEG frames
// for the fly-by-wire deck. It reads the screen the way screen sharing does; it does not touch the game.
//   Build: swiftc -O native/gameview.swift -o ../bin/gameview
//   gameview --check                    prints "allowed" or "denied" (Screen Recording permission)
//   gameview --front                    prints the focused window as "app | title"
//   gameview --windows                  lists windows that might be the game
//   gameview [--fps 5] [--width 960]    frames on stdout, each a 4-byte big-endian length then a JPEG;
//                                       one status word per line on stderr: ok, nowindow, permission
// It exits when its stdin closes, so it never outlives the service that started it.
import Foundation
import AppKit
import ScreenCaptureKit
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

let args = CommandLine.arguments
func option(_ name: String, _ fallback: Double) -> Double {
    guard let i = args.firstIndex(of: name), i + 1 < args.count, let v = Double(args[i + 1]) else { return fallback }
    return v
}
if args.contains("--check") { print(CGPreflightScreenCaptureAccess() ? "allowed" : "denied"); exit(0) }

// --front prints "app | window title" for the window that has focus, so the deck can tell the game from
// other Wine windows such as Steam. It prints nothing when the title cannot be read.
if args.contains("--front") {
    guard CGPreflightScreenCaptureAccess(), let app = NSWorkspace.shared.frontmostApplication else { exit(0) }
    let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
    // The list runs front to back. The game's full-screen window sits on a raised layer, so the layer is not
    // checked; tiny windows (tooltips, toasts) are skipped.
    let front = list.first {
        let bounds = $0[kCGWindowBounds as String] as? [String: Any]
        return ($0[kCGWindowOwnerPID as String] as? Int32) == app.processIdentifier && ((bounds?["Width"] as? Double) ?? 0) >= 200 && ((bounds?["Height"] as? Double) ?? 0) >= 150
    }
    if let front { print("\(app.localizedName ?? "") | \(front[kCGWindowName as String] as? String ?? "")") }
    exit(0)
}
// --windows lists candidate windows (app name, title, size), to see what the game calls itself.
if args.contains("--windows") {
    Task {
        let content = try? await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false)
        let wide = try! NSRegularExpression(pattern: "elite|frontier|steam|wine|highball|edlaunch", options: [.caseInsensitive])
        for w in content?.windows ?? [] {
            let text = "\(w.owningApplication?.applicationName ?? "?") | \(w.title ?? "") | \(Int(w.frame.width))x\(Int(w.frame.height)) | onscreen=\(w.isOnScreen)"
            if wide.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) != nil && w.frame.width >= 200 { print(text) }
        }
        exit(0)
    }
    RunLoop.main.run()
}
let fps = min(15, max(1, option("--fps", 5))), maxWidth = min(1920, max(320, option("--width", 960)))
let pattern = try! NSRegularExpression(pattern: "elite.{0,3}dangerous", options: [.caseInsensitive])
func matches(_ text: String?) -> Bool {
    guard let text, !text.isEmpty else { return false }
    return pattern.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) != nil
}
var lastStatus = ""
func status(_ word: String) { if word != lastStatus { lastStatus = word; FileHandle.standardError.write(Data((word + "\n").utf8)) } }

func gameWindow() async -> SCWindow? {
    // Windows on another Space count too. The game runs under Wine, so it is found by its window title.
    guard let content = try? await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: false) else { return nil }
    return content.windows
        .filter { $0.frame.width >= 320 && $0.frame.height >= 200 && (matches($0.title) || matches($0.owningApplication?.applicationName)) }
        .max { $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height }
}
func jpeg(_ image: CGImage) -> Data? {
    let data = NSMutableData()
    guard let dest = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
    CGImageDestinationAddImage(dest, image, [kCGImageDestinationLossyCompressionQuality: 0.5] as CFDictionary)
    return CGImageDestinationFinalize(dest) ? data as Data : nil
}

// A command-line program must open its window-server connection before it can capture.
_ = CGMainDisplayID()
Thread.detachNewThread { while let _ = readLine(strippingNewline: false) {}; exit(0) }
signal(SIGPIPE, SIG_IGN)

Task {
    if !CGPreflightScreenCaptureAccess() { status("permission"); _ = CGRequestScreenCaptureAccess(); exit(3) }
    var window: SCWindow? = nil, found = Date.distantPast
    while true {
        let started = Date()
        if window == nil || started.timeIntervalSince(found) > 5 { window = await gameWindow(); found = started }
        guard let w = window else { status("nowindow"); try? await Task.sleep(nanoseconds: 2_000_000_000); continue }
        let config = SCStreamConfiguration()
        let scale = min(1, maxWidth / max(1, w.frame.width))
        config.width = max(2, Int(w.frame.width * scale)); config.height = max(2, Int(w.frame.height * scale))
        config.showsCursor = false
        do {
            let image = try await SCScreenshotManager.captureImage(contentFilter: SCContentFilter(desktopIndependentWindow: w), configuration: config)
            if let data = jpeg(image) {
                var length = UInt32(data.count).bigEndian
                var frame = Data(bytes: &length, count: 4); frame.append(data)
                do { try FileHandle.standardOutput.write(contentsOf: frame) } catch { exit(0) }
                status("ok")
            }
        } catch { window = nil }
        let wait = 1 / fps - Date().timeIntervalSince(started)
        if wait > 0 { try? await Task.sleep(nanoseconds: UInt64(wait * 1_000_000_000)) }
    }
}
RunLoop.main.run()
