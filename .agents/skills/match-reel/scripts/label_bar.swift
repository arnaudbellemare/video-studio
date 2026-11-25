// usage: swift label_bar.swift <column-width> <out.png> <label> [<label> ...]
// Writes a 30-px-high dark bar with one centred label per column.
import AppKit
let args = CommandLine.arguments
let col = Int(args[1])!, out = args[2], labels = Array(args[3...])
let width = col * labels.count
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: width, pixelsHigh: 30, bitsPerSample: 8, samplesPerPixel: 4,
                           hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.saveGraphicsState(); NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
NSColor(white: 0.07, alpha: 1).setFill(); NSRect(x: 0, y: 0, width: width, height: 30).fill()
for (i, l) in labels.enumerated() {
    let s = NSAttributedString(string: l, attributes: [.font: NSFont(name: "HelveticaNeue-Medium", size: 14)!,
                                                       .foregroundColor: NSColor(white: 0.92, alpha: 1)])
    s.draw(at: NSPoint(x: CGFloat(i * col) + (CGFloat(col) - s.size().width) / 2, y: (30 - s.size().height) / 2))
}
NSGraphicsContext.restoreGraphicsState()
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out))
