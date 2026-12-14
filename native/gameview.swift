// gameview: captures the Elite Dangerous window, and only that window, as a stream of small JPEG frames
// for the fly-by-wire deck. It reads the screen the way screen sharing does; it does not touch the game.
//   Build: swiftc -O native/gameview.swift -o ../bin/gameview
//   gameview --check                    prints "allowed" or "denied" (Screen Recording permission)
//   gameview --front                    prints the focused window as "app | title"
//   gameview --windows                  lists windows that might be the game
//   gameview [--fps 20] [--width 960]   frames on stdout, each a 4-byte big-endian length then a JPEG;
//                                       one status word per line on stderr: ok, nowindow, permission
// It exits when its stdin closes, so it never outlives the service that started it.
import Foundation
import AppKit
import ApplicationServices
import ScreenCaptureKit
import CoreGraphics
import ImageIO
import CoreImage
import CoreMedia
import UniformTypeIdentifiers

let args = CommandLine.arguments
func option(_ name: String, _ fallback: Double) -> Double {
    guard let i = args.firstIndex(of: name), i + 1 < args.count, let v = Double(args[i + 1]) else { return fallback }
    return v
}
if args.contains("--check") { print(CGPreflightScreenCaptureAccess() ? "allowed" : "denied"); exit(0) }

// --front prints "app | window title" for the window that has focus, so the deck can tell the game from
// other Wine windows such as Steam. It prints nothing when the title cannot be read.
// --raise brings the game's window to the front, waits up to three seconds for it to get there, and prints the result.
if args.contains("--raise") {
    func frontLine() -> String {
        guard let app = NSWorkspace.shared.frontmostApplication else { return "" }
        let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
        let w = list.first { ($0[kCGWindowOwnerPID as String] as? Int32) == app.processIdentifier && ((($0[kCGWindowBounds as String] as? [String: Any])?["Width"] as? Double) ?? 0) >= 200 }
        return "\(app.localizedName ?? "") | \(w?[kCGWindowName as String] as? String ?? "")"
    }
    let isGame: (String) -> Bool = { $0.range(of: "\\| ?elite.{0,3}dangerous \\(client\\)$", options: [.regularExpression, .caseInsensitive]) != nil }
    let all = CGWindowListCopyWindowInfo([.optionAll], kCGNullWindowID) as? [[String: Any]] ?? []
    guard let game = all.first(where: { isGame("x | " + (($0[kCGWindowName as String] as? String) ?? "")) }),
          let pid = game[kCGWindowOwnerPID as String] as? Int32, let app = NSRunningApplication(processIdentifier: pid) else { print("nowindow"); exit(2) }
    if !isGame(frontLine()) {
        app.activate(options: [.activateAllWindows])
        // Ask the window itself to come forward too, in case the app has another window (Steam) on top.
        // A background tool may not activate another app directly on recent macOS; the accessibility route is allowed.
        let ax = AXUIElementCreateApplication(pid); var value: CFTypeRef?
        let set = AXUIElementSetAttributeValue(ax, kAXFrontmostAttribute as CFString, kCFBooleanTrue)
        if args.contains("--verbose") { FileHandle.standardError.write(Data("trusted \(AXIsProcessTrusted()) frontmost-set \(set.rawValue)\n".utf8)) }
        if AXUIElementCopyAttributeValue(ax, kAXWindowsAttribute as CFString, &value) == .success, let windows = value as? [AXUIElement] {
            for w in windows { var t: CFTypeRef?; AXUIElementCopyAttributeValue(w, kAXTitleAttribute as CFString, &t)
                if isGame("x | " + ((t as? String) ?? "")) { AXUIElementPerformAction(w, kAXRaiseAction as CFString); AXUIElementSetAttributeValue(w, kAXMainAttribute as CFString, kCFBooleanTrue) } }
        }
        for _ in 0..<60 { if isGame(frontLine()) { break }; RunLoop.current.run(until: Date().addingTimeInterval(0.05)) }
    }
    print(isGame(frontLine()) ? "raised" : "failed"); exit(isGame(frontLine()) ? 0 : 1)
}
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
let fps = min(30, max(1, option("--fps", 20))), maxWidth = min(1920, max(320, option("--width", 960)))
let quality = min(0.9, max(0.2, option("--quality", 0.45)))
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
// One continuous capture stream, which is far quicker than taking a screenshot per frame. The newest frame
// is sent again once a second while the picture is still, so a paused game does not look like a lost view.
final class Frames: NSObject, SCStreamOutput, SCStreamDelegate {
    let queue = DispatchQueue(label: "gameview.frames")
    let context = CIContext()
    let quality: Double
    var last: Data? = nil, lastSent = Date.distantPast, stopped = false
    init(quality: Double) { self.quality = quality }
    func send(_ data: Data) {
        var length = UInt32(data.count).bigEndian
        var frame = Data(bytes: &length, count: 4); frame.append(data)
        do { try FileHandle.standardOutput.write(contentsOf: frame) } catch { exit(0) }
        lastSent = Date(); status("ok")
    }
    func stream(_ stream: SCStream, didOutputSampleBuffer buffer: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .screen, let pixels = buffer.imageBuffer,
              let info = CMSampleBufferGetSampleAttachmentsArray(buffer, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
              let raw = info.first?[.status] as? Int, SCFrameStatus(rawValue: raw) == .complete,
              let space = CGColorSpace(name: CGColorSpace.sRGB),
              let data = context.jpegRepresentation(of: CIImage(cvPixelBuffer: pixels), colorSpace: space,
                  options: [kCGImageDestinationLossyCompressionQuality as CIImageRepresentationOption: quality]) else { return }
        last = data; send(data)
    }
    func stream(_ stream: SCStream, didStopWithError error: Error) { queue.async { self.stopped = true } }
    func keepAlive() { queue.async { if let last = self.last, Date().timeIntervalSince(self.lastSent) > 1 { self.send(last) } } }
    func isStopped() -> Bool { queue.sync { stopped } }
}

// A command-line program must open its window-server connection before it can capture.
_ = CGMainDisplayID()
Thread.detachNewThread { while let _ = readLine(strippingNewline: false) {}; exit(0) }
signal(SIGPIPE, SIG_IGN)

Task {
    if !CGPreflightScreenCaptureAccess() { status("permission"); _ = CGRequestScreenCaptureAccess(); exit(3) }
    while true {
        guard let w = await gameWindow() else { status("nowindow"); try? await Task.sleep(nanoseconds: 2_000_000_000); continue }
        let config = SCStreamConfiguration()
        let scale = min(1, maxWidth / max(1, w.frame.width)), size = w.frame.size
        config.width = max(2, Int(size.width * scale)) & ~1; config.height = max(2, Int(size.height * scale)) & ~1
        config.minimumFrameInterval = CMTime(value: 1, timescale: CMTimeScale(fps))
        config.pixelFormat = kCVPixelFormatType_32BGRA; config.queueDepth = 3; config.showsCursor = false
        let frames = Frames(quality: quality)
        let stream = SCStream(filter: SCContentFilter(desktopIndependentWindow: w), configuration: config, delegate: frames)
        do {
            try stream.addStreamOutput(frames, type: .screen, sampleHandlerQueue: frames.queue)
            try await stream.startCapture()
        } catch { try? await Task.sleep(nanoseconds: 1_000_000_000); continue }
        // Run until the stream ends, the window goes away or it changes size.
        var checks = 0
        while !frames.isStopped() {
            try? await Task.sleep(nanoseconds: 500_000_000); frames.keepAlive(); checks += 1
            if checks % 6 == 0 { guard let now = await gameWindow(), now.windowID == w.windowID, now.frame.size == size else { break } }
        }
        try? await stream.stopCapture()
    }
}
RunLoop.main.run()
