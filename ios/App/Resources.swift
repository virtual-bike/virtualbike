import Foundation

// Both the WebKit origin and ThreeRT's virtual HTTPS origin serve only immutable
// bundle resources. Never resolve a URL against the profile or Documents folder.
struct Resources {
  let root: URL
  static let port: UInt16 = 5188
  static let origin = "http://127.0.0.1:\(port)"
  static let types = [
    "js": "text/javascript", "json": "application/json", "html": "text/html; charset=utf-8",
    "css": "text/css", "wasm": "application/wasm", "woff2": "font/woff2", "svg": "image/svg+xml",
    "jpg": "image/jpeg", "png": "image/png", "webp": "image/webp", "glb": "model/gltf-binary",
    "hdr": "application/octet-stream", "bin": "application/octet-stream",
    "rsp": "application/octet-stream",
  ]

  func read(_ raw: String) -> (mime: String, data: Data)? {
    guard let path = raw.removingPercentEncoding, path.hasPrefix("/"),
      !path.contains("\\"), !path.contains("\0"),
      !path.split(separator: "/").contains(where: { $0.hasPrefix(".") })
    else { return nil }
    let name =
      path == "/" ? "index.html" : path == "/api/worlds" ? "worlds.json" : String(path.dropFirst())
    let url = root.appendingPathComponent(name).resolvingSymlinksInPath()
    guard url.path.hasPrefix(root.resolvingSymlinksInPath().path + "/"),
      let type = Self.types[url.pathExtension.lowercased()],
      let data = try? Data(contentsOf: url, options: .mappedIfSafe)
    else { return nil }
    return (type, data)
  }

  func response(_ request: String) -> Data {
    let lines = request.components(separatedBy: "\r\n")
    let fields = lines[0].split(separator: " ")
    guard fields.count == 3, ["GET", "HEAD"].contains(String(fields[0])),
      let path = fields[1].split(separator: "?").first,
      lines.filter({ $0.lowercased().hasPrefix("host:") }).map({ $0.lowercased() }) == [
        "host: 127.0.0.1:\(Self.port)"
      ],
      let file = read(String(path))
    else {
      return Data("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".utf8)
    }
    var result = Data(
      "HTTP/1.1 200 OK\r\nContent-Type: \(file.mime)\r\nContent-Length: \(file.data.count)\r\nX-Content-Type-Options: nosniff\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"
        .utf8)
    if fields[0] == "GET" { result.append(file.data) }
    return result
  }
}
