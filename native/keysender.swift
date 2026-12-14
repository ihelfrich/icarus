// Key sender for Elite Cockpit's fly-by-wire. Reads lines from standard input and posts one keyboard event
// per line: "d 38" presses macOS key code 38, "u 38" releases it. It does nothing else: no timing, no
// sequences, no reading of the screen or the game. Needs the Accessibility permission to post events.
//   Build: swiftc -O native/keysender.swift -o ../bin/keysender
//   keysender --check   prints whether the permission is granted, then exits
import Foundation
import CoreGraphics
import ApplicationServices

if CommandLine.arguments.contains("--check") {
    print(AXIsProcessTrusted() ? "trusted" : "untrusted")
    exit(0)
}
let source = CGEventSource(stateID: .hidSystemState)
var held = Set<CGKeyCode>()
func post(_ code: CGKeyCode, _ down: Bool) {
    guard let event = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: down) else { return }
    event.post(tap: .cghidEventTap)
    if down { held.insert(code) } else { held.remove(code) }
}
// If the service goes away, let go of every key rather than leave one stuck down.
func releaseAll() { for code in held { post(code, false) } }
signal(SIGTERM) { _ in releaseAll(); exit(0) }
print("ready"); fflush(stdout)
while let line = readLine() {
    let parts = line.split(separator: " ")
    guard parts.count == 2, let code = UInt16(parts[1]), code < 128, parts[0] == "d" || parts[0] == "u" else { continue }
    post(CGKeyCode(code), parts[0] == "d")
}
releaseAll()
