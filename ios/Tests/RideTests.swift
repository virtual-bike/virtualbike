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
      // Exercise the same controller, WebKit bridge and Metal engine as a ride.
      _ = try await web.evaluateJavaScript("""
        window.paintSeen = false
        window.tileSeen = false
        const forward = rideDisplay.send
        rideDisplay.send = packet => {
          if (packet.bikeColor === '#bcf234') window.paintSeen = true
          if (packet.tile && JSON.parse(packet.data)?.buildings?.length) window.tileSeen = true
          return forward(packet)
        }
        document.querySelector('#settings').click()
        document.querySelector('[data-paint="#bcf234"]').click()
        document.querySelector('#apply').click()
        """)
      try await waitFor("window.paintSeen")
      _ = try await web.evaluateJavaScript("""
        document.querySelector('#routes').click()
        document.querySelector('#coast').click()
        """)
      try await waitFor("document.querySelector('#routeName').textContent.includes('Harbor')")
      _ = try await web.evaluateJavaScript("""
        // Supply a small unbundled world without depending on the network.
        window.desktopWorlds = []
        const realFetch = window.fetch
        window.fetch = (input, options) => {
          const url = String(input)
          if (!url.includes('huggingface.co/')) return realFetch(input, options)
          const world = {
            formatVersion:'0.1', name:'Test', roads:'road.json',
            routes:[{id:'a',name:'Shore',steps:[{edge:'road',reverse:false}]}],
            environment:{kind:'geographic',waterLevelM:-2,attribution:'Test',
              tiles:[{path:'tile.json',positionM:[0,0,-100],radiusM:200}]}
          }
          const road = {nodes:{a:[0,0,0],b:[0,4,-200]},edges:{
            road:{from:'a',to:'b',widthM:7,samples:[[0,0,0,0],[200,0,4,-200]]}}}
          const tile = {x:-160,z:-240,rows:81,cols:81,step:4,heights:Array(6561).fill(0),
            trees:[], buildings:[{ring:[[10,-20],[20,-20],[20,-30],[10,-30]],height:5}]}
          return Promise.resolve(Response.json(url.endsWith('world.json') ? world :
            url.endsWith('road.json') ? road : url.endsWith('tile.json') ? tile : {sha:'a'.repeat(40)}))
        }
        document.querySelector('#routes').click()
        document.querySelector('#washington').click()
        """)
      try await waitFor("window.tileSeen", seconds: 60)
      try await waitFor("document.documentElement.classList.contains('metal')")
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
