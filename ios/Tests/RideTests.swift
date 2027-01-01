import Metal
import UIKit
import WebKit
import XCTest

final class RideTests: XCTestCase {
  @MainActor
  func testRenderer() async throws {
    let window = try XCTUnwrap(UIApplication.shared.delegate?.window ?? nil)
    let controller = try XCTUnwrap(window.rootViewController)
    let web = try XCTUnwrap(controller.view.subviews.compactMap { $0 as? WKWebView }.first)

    func waitFor(_ expression: String, seconds: Int = 30) async throws {
      for _ in 0..<(seconds * 4) {
        if (try? await web.evaluateJavaScript(expression)) as? Bool == true { return }
        try await Task.sleep(nanoseconds: 250_000_000)
      }
      let status = try? await web.evaluateJavaScript(
        "document.getElementById('threeRT')?.dataset.state")
      XCTFail("Timed out waiting for \(expression), renderer state \(String(describing: status))")
      throw CancellationError()
    }

    try await waitFor("!!window.bikeIOS && !!document.getElementById('routeName')?.textContent")
    if let device = MTLCreateSystemDefaultDevice() {
      print("Testing ThreeRT on \(device.name)")
      try await waitFor("document.documentElement.classList.contains('metal')", seconds: 125)
      try await waitFor(
        "['hybrid','raster'].includes(document.getElementById('threeRT').dataset.renderer)")
      try await waitFor("document.getElementById('threeRT').hidden")
    } else {
      print("No Metal device. Testing error handling and ride controls.")
      try await waitFor("document.getElementById('threeRT').dataset.state === 'error'")
      try await waitFor("!document.getElementById('threeRT').hidden")
      try await waitFor("!document.documentElement.classList.contains('metal')")
    }
    _ = try await web.evaluateJavaScript("document.getElementById('toggle').click()")
    try await waitFor("document.getElementById('time').textContent !== '00:00'")
  }
}
