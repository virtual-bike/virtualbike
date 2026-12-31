import Foundation

@main
struct ResourceTests {
  static func main() throws {
    let root = URL(fileURLWithPath: ".local/ios/Web", isDirectory: true)
    let files = Resources(root: root)
    for url in ["/", "/index.html", "/api/worlds", "/bridge.js", "/terrain/washington.png"] {
      precondition(files.read(url) != nil, url)
    }
    for url in [
      "/../project.json", "/%2e%2e/project.json", "/index.html%00", "/x%5Cfile.js", "/.env",
    ] {
      precondition(files.read(url) == nil, url)
    }
    func response(_ host: String, _ method: String) -> String {
      String(
        decoding: files.response("\(method) /index.html?x=1 HTTP/1.1\r\nHost: \(host)"),
        as: UTF8.self)
    }
    let local = "127.0.0.1:5188"
    precondition(response(local, "GET").contains("bridge.js"))
    precondition(!response(local, "HEAD").contains("bridge.js"))
    precondition(response("remote.test", "GET").contains("404"))
    precondition(response(local, "POST").contains("404"))
    print("Swift bundle and origin checks passed")
  }
}
