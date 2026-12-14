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
// Modifier keys: the general flag, plus the flag that says which side of the keyboard it is. Games running
// under Wine read a modifier from these flags, not from the key press alone, so without them a combination
// such as Right Control + M arrives as a bare M.
let modifiers: [CGKeyCode: UInt64] = [
    56: 0x20000 | 0x2, 60: 0x20000 | 0x4,        // left, right shift
    59: 0x40000 | 0x1, 62: 0x40000 | 0x2000,     // left, right control
    58: 0x80000 | 0x20, 61: 0x80000 | 0x40,      // left, right alt
    55: 0x100000 | 0x8, 54: 0x100000 | 0x10,     // left, right command
]
func flags() -> CGEventFlags { CGEventFlags(rawValue: held.reduce(UInt64(0x100)) { $0 | (modifiers[$1] ?? 0) }) }
func post(_ code: CGKeyCode, _ down: Bool) {
    if down { held.insert(code) } else { held.remove(code) }
    guard let event = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: down) else { return }
    if modifiers[code] != nil { event.type = .flagsChanged }
    event.flags = flags()
    event.post(tap: .cghidEventTap)
    // Give the game a moment to register a modifier before the key that follows it, and after the key before it.
    if modifiers[code] != nil { usleep(15_000) }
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
