#if RIDE_METAL
  import QuartzCore
  import UIKit

  final class MetalSurface: UIView {
    override class var layerClass: AnyClass { CAMetalLayer.self }
    var metal: CAMetalLayer { layer as! CAMetalLayer }
    var pixels: CGSize {
      let ratio = bounds.width / max(1, bounds.height)
      return CGSize(width: max(1, (540 * ratio).rounded()), height: 540)
    }
  }

  private let rideSink: threert_sink = { text, context in
    guard let text, let context else { return }
    Unmanaged<MetalRide>.fromOpaque(context).takeUnretainedValue().receive(String(cString: text))
  }

  // ThreeRT stores its JavaScriptCore context in thread-local state. All engine
  // calls stay on one thread, including asset replies and display-link callbacks.
  final class MetalRide: Thread {
    private static let ownership = NSLock()
    private let layer: CAMetalLayer
    private let files = Resources(
      root: Bundle.main.resourceURL!.appendingPathComponent("MetalGame"))
    private let runtime = Bundle.main.resourceURL!.appendingPathComponent("MetalRuntime")
    private let lock = NSLock()
    private var road: Object?
    private var frame: Object?
    private var terrain: [Object] = []
    private var size: CGSize
    private var resized: CGSize?
    private var active = true
    private var running = true
    private var ready = false
    private var shown = false
    private var requests: [Object] = []
    private(set) var presented = false
    var status: ((String) -> Void)?

    init(layer: CAMetalLayer, size: CGSize) {
      self.layer = layer
      self.size = size
      super.init()
      stackSize = 16 << 20
      qualityOfService = .userInteractive
    }
    // Coalesce controller frames while compiling shaders or loading a world.
    func update(_ packet: Object) {
      lock.withLock {
        if packet["road"] != nil {
          road = packet
          frame = nil
          terrain.removeAll()
        } else if packet["tile"] != nil {
          terrain.append(packet)
        } else {
          frame = packet
        }
      }
    }
    func resize(_ value: CGSize) { lock.withLock { resized = value } }
    func visible(_ value: Bool) { lock.withLock { active = value } }

    private func send(_ state: String) {
      DispatchQueue.main.async { [weak self] in
        if state == "rendered" { self?.presented = true }
        self?.status?(state)
      }
    }
    private func json(_ object: Object) -> String {
      guard let bytes = try? JSONSerialization.data(withJSONObject: object) else { return "{}" }
      return String(decoding: bytes, as: UTF8.self)
    }
    private func script(_ name: String) throws -> String {
      try String(contentsOf: runtime.appendingPathComponent(name), encoding: .utf8)
    }
    @discardableResult private func check(_ error: UnsafeMutablePointer<CChar>?) -> Bool {
      guard let error else { return true }
      NSLog("ThreeRT: %@", String(cString: error))
      threert_free(error)
      cancel()
      send("error")
      return false
    }
    override func main() {
      Self.ownership.lock()
      defer { Self.ownership.unlock() }
      guard !isCancelled else { return }
      do {
        guard let data = files.read("/files.json")?.data,
          let plan = try JSONSerialization.jsonObject(with: data) as? Object,
          let modules = plan["modules"] as? Object
        else { return send("error") }
        var game: Object = [
          "id": "org.virtualbike.ios", "title": "VirtualBike", "slug": "virtualbike",
          "entry": "game.js", "renderer": "hybrid", "revision": ["modules": modules],
        ]
        for key in ["input", "hybrid", "hybridV2"] { game[key] = plan[key] }
        let boot: Object = [
          "platform": "ios", "game": game, "url": "https://app.threert.local/index.html",
          "title": "VirtualBike", "host": ["messages": true], "renderer": "native",
          "rayTracing": true,
          "initialHeight": 540, "resolution": 540, "targetFps": 30, "frameLatency": 2,
          "fixed": true, "adaptive": false, "preset": "original", "tune": "stock",
          "stats": ["shown": false],
          "input": ["capabilities": ["input.touch"], "mode": "touch", "scheme": "touch"] as Object,
          "saves": [
            "folder": FileManager.default.urls(
              for: .applicationSupportDirectory, in: .userDomainMask)[0].path, "game": "ride",
          ],
        ]
        let js = try script("runtime.js")
        threert_set_sink(rideSink, Unmanaged.passUnretained(self).toOpaque())
        defer { threert_stop() }
        guard
          check(
            threert_start(
              Unmanaged.passUnretained(layer).toOpaque(), Int32(size.width), Int32(size.height), 1,
              json(boot), js))
        else { return }
        for name in ["three-hybrid.js", "pad.js", "player.js"] {
          guard check(threert_eval(try script(name), name)) else { return }
        }
        let link = CADisplayLink(target: self, selector: #selector(tick))
        link.preferredFrameRateRange = CAFrameRateRange(minimum: 30, maximum: 30, preferred: 30)
        link.add(to: .current, forMode: .common)
        while !isCancelled {
          autoreleasepool {
            _ = RunLoop.current.run(mode: .default, before: Date(timeIntervalSinceNow: 0.1))
          }
        }
        link.invalidate()
      } catch {
        send("error")
      }
    }

    fileprivate func receive(_ text: String) {
      guard let msg = (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? Object else {
        return
      }
      switch msg["type"] as? String {
      case "fetch": requests.append(msg)
      case "host":
        guard let value = msg["value"] as? String else { return }
        switch value {
        case "ready":
          ready = true
          send(value)
        case "hybrid", "raster": send(value)
        case let request where request.hasPrefix("tile:"): send(request)
        case "error":
          cancel()
          send(value)
        default: break
        }
      case "error":
        NSLog("ThreeRT: %@", msg["message"] as? String ?? "runtime failure")
        cancel()
        send("error")
      default: break
      }
    }
    private func serve(_ request: Object) {
      guard let id = request["id"], let url = request["url"] as? String else { return }
      let base = "https://app.threert.local"
      guard url.hasPrefix(base + "/"),
        let file = files.read(String(url.dropFirst(base.count)).components(separatedBy: "?")[0])
      else {
        check(
          threert_event(json(["type": "net", "id": id, "error": "Missing bundled file"]), nil, 0))
        return
      }
      let event = json(["type": "net", "id": id, "status": 200, "url": url, "mime": file.mime])
      file.data.withUnsafeBytes { bytes in
        _ = check(threert_event(event, bytes.bindMemory(to: UInt8.self).baseAddress, bytes.count))
      }
    }
    @objc private func tick() {
      guard !isCancelled else { return }
      let (visible, newSize, route, position, tiles) = lock.withLock {
        defer {
          if active {
            resized = nil
            road = nil
            frame = nil
            terrain.removeAll()
          }
        }
        return (active, resized, road, frame, terrain)
      }
      if visible != running {
        running = visible
        check(threert_visible(visible))
      }
      guard visible else { return }
      if let newSize, newSize != size {
        size = newSize
        check(threert_resize(Int32(size.width), Int32(size.height), 1))
      }
      let batch = requests
      requests.removeAll()
      for request in batch { serve(request) }
      for packet in [route, position].compactMap({ $0 }) + tiles {
        check(threert_event(json(["type": "host", "value": packet]), nil, 0))
      }
      var drawn = false
      threert_pace(1.0 / 30.0)
      if check(threert_frame(&drawn)), drawn, ready, !shown {
        shown = true
        send("rendered")
      }
    }
  }
#endif
