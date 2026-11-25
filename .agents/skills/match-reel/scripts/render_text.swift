// usage: swift render_text.swift <spec.json> <out-dir>
// spec: {"width":480,"height":360,"items":[{"id":"w01","text":"NEVER","font":"Helvetica-Bold","size":62,
//        "rgb":[240,241,245],"center_y":179,"bg":"black"|"clear"}]}
// Writes <out-dir>/<id>.png per item, plus black.png and clear.png.
import AppKit
let spec = try! JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))) as! [String: Any]
let outDir = CommandLine.arguments[2]
let w = spec["width"] as! Int, h = spec["height"] as! Int

func render(text: String, font: NSFont?, color: NSColor?, centerY: CGFloat, black: Bool, path: String, kern: CGFloat = 0) {
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: w, pixelsHigh: h, bitsPerSample: 8, samplesPerPixel: 4,
                               hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    rep.size = NSSize(width: w, height: h)
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    if black { NSColor.black.setFill(); NSRect(x: 0, y: 0, width: w, height: h).fill() }
    if let font = font, let color = color, !text.isEmpty {
        let s = NSAttributedString(string: text, attributes: [.font: font, .foregroundColor: color, .kern: kern])
        // Centre the cap height (not the line box) on centerY, measured from the top.
        let capMid = font.capHeight / 2
        let baselineFromTop = centerY + capMid
        s.draw(at: NSPoint(x: (CGFloat(w) - s.size().width) / 2, y: CGFloat(h) - baselineFromTop + font.descender))
    }
    NSGraphicsContext.restoreGraphicsState()
    try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: path))
}

render(text: "", font: nil, color: nil, centerY: 0, black: true, path: "\(outDir)/black.png")
render(text: "", font: nil, color: nil, centerY: 0, black: false, path: "\(outDir)/clear.png")
for item in spec["items"] as! [[String: Any]] {
    let rgb = item["rgb"] as! [Int]
    let font = NSFont(name: item["font"] as! String, size: CGFloat(item["size"] as! Double))!
    let color = NSColor(srgbRed: CGFloat(rgb[0]) / 255, green: CGFloat(rgb[1]) / 255, blue: CGFloat(rgb[2]) / 255, alpha: 1)
    render(text: item["text"] as! String, font: font, color: color, centerY: CGFloat(item["center_y"] as! Double),
           black: (item["bg"] as? String ?? "black") == "black", path: "\(outDir)/\(item["id"] as! String).png",
           kern: CGFloat(item["kern"] as? Double ?? 0))
}
print("ok")
