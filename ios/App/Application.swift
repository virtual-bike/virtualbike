import Metal
import UIKit
import WebKit

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  var window: UIWindow?
  let ride = RideController()

  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    let window = UIWindow(frame: UIScreen.main.bounds)
    window.rootViewController = ride
    self.window = window
    window.makeKeyAndVisible()
    return true
  }
  func applicationDidBecomeActive(_ application: UIApplication) {
    application.isIdleTimerDisabled = true
    ride.resume()
  }
  func applicationWillResignActive(_ application: UIApplication) {
    application.isIdleTimerDisabled = false
    ride.pause()
  }
  func applicationDidEnterBackground(_ application: UIApplication) { ride.disconnect() }
  func applicationWillTerminate(_ application: UIApplication) { ride.disconnect() }
}

final class RideController: UIViewController, WKScriptMessageHandlerWithReply, WKNavigationDelegate,
  WKUIDelegate
{
  private let server = Loopback()
  private var web: WKWebView!
  private lazy var radio = Bluetooth(self) { [weak self] in self?.send($0) }
  #if RIDE_METAL
    private let surface = MetalSurface()
    private var engine: MetalRide?
  #endif
  override var prefersStatusBarHidden: Bool { true }
  override var prefersHomeIndicatorAutoHidden: Bool { true }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = UIColor(red: 0.06, green: 0.1, blue: 0.11, alpha: 1)
    let config = WKWebViewConfiguration()
    config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "bike")
    config.allowsInlineMediaPlayback = true
    config.preferences.isElementFullscreenEnabled = true
    #if RIDE_METAL
      view.addSubview(surface)
    #endif
    web = WKWebView(frame: .zero, configuration: config)
    web.isOpaque = false
    web.backgroundColor = .clear
    web.scrollView.backgroundColor = .clear
    web.scrollView.contentInsetAdjustmentBehavior = .never
    web.scrollView.isScrollEnabled = false
    web.navigationDelegate = self
    web.uiDelegate = self
    view.addSubview(web)
    do {
      try server.start { [weak self] failure in
        guard let self else { return }
        if let failure { return self.alert(failure) }
        self.web.load(URLRequest(url: URL(string: Resources.origin + "/")!))
      }
    } catch { alert(error.localizedDescription) }
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    let frame = view.safeAreaLayoutGuide.layoutFrame
    web.frame = frame
    #if RIDE_METAL
      surface.frame = frame
      engine?.resize(surface.pixels)
    #endif
  }

  func pause() {
    web?.evaluateJavaScript("window.dispatchEvent(new Event('bikePause'))")
    #if RIDE_METAL
      engine?.visible(false)
    #endif
  }
  func resume() {
    #if RIDE_METAL
      engine?.visible(true)
    #endif
  }
  func disconnect() { radio.close() }

  private func send(_ event: Object) {
    web.callAsyncJavaScript(
      "window.bikeEvent?.(event)", arguments: ["event": event], in: nil, in: .page
    ) { _ in }
  }
  private func alert(_ message: String, done: @escaping () -> Void = {}) {
    let prompt = UIAlertController(title: "VirtualBike", message: message, preferredStyle: .alert)
    prompt.addAction(UIAlertAction(title: "OK", style: .default) { _ in done() })
    present(prompt, animated: true)
  }
  func webView(
    _ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
    initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void
  ) {
    alert(message, done: completionHandler)
  }
  func webView(
    _ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
    initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void
  ) {
    let prompt = UIAlertController(title: "VirtualBike", message: message, preferredStyle: .alert)
    prompt.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
    prompt.addAction(
      UIAlertAction(title: NSLocalizedString("Cancel", comment: ""), style: .cancel) { _ in
        completionHandler(false)
      })
    present(prompt, animated: true)
  }
  func webView(
    _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    guard let url = action.request.url else { return decisionHandler(.cancel) }
    if url.absoluteString.hasPrefix(Resources.origin + "/")
      && action.targetFrame?.isMainFrame == true
    {
      return decisionHandler(.allow)
    }
    if action.navigationType == .linkActivated && url.scheme == "https" {
      UIApplication.shared.open(url)
    }
    decisionHandler(.cancel)
  }
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    disconnect()
    #if RIDE_METAL
      stopMetal("closed")
    #endif
    webView.reload()
  }

  func userContentController(
    _ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
    replyHandler reply: @escaping Reply
  ) {
    let origin = message.frameInfo.securityOrigin
    guard message.webView === web, message.frameInfo.isMainFrame, origin.protocol == "http",
      origin.host == "127.0.0.1", origin.port == Int(Resources.port),
      let body = message.body as? Object, let op = body["op"] as? String
    else {
      return reply(nil, "Invalid app message.")
    }
    switch op {
    case "share": share(body, reply)
    #if RIDE_METAL
      case "startMetal":
        if engine != nil { stopMetal("closed") }
        startMetal()
        reply(true, nil)
      case "photo":
        guard engine?.presented == true, !surface.bounds.isEmpty else {
          return reply(nil, "Waiting for ThreeRT.")
        }
        let format = UIGraphicsImageRendererFormat()
        format.scale = surface.pixels.height / surface.bounds.height
        let image = UIGraphicsImageRenderer(bounds: surface.bounds, format: format)
        var captured = false
        let data = image.jpegData(withCompressionQuality: 0.92) { _ in
          captured = surface.drawHierarchy(in: surface.bounds, afterScreenUpdates: false)
        }
        if captured { reply(data.base64EncodedString(), nil) }
        else { reply(nil, "Photo unavailable.") }
      case "frame":
        if let packet = body["packet"] as? Object { engine?.update(packet) }
        reply(true, nil)
    #endif
    default: radio.handle(op, body, reply)
    }
  }

  private func share(_ body: Object, _ reply: @escaping Reply) {
    guard presentedViewController == nil,
      let name = body["name"] as? String, name.count <= 180,
      name == (name as NSString).lastPathComponent,
      ["fit", "zip", "jpg", "jpeg", "png"].contains((name as NSString).pathExtension.lowercased()),
      let encoded = body["data"] as? String, let data = Data(base64Encoded: encoded)
    else {
      return reply(nil, "Cannot share this file.")
    }
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    do {
      try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
      let file = dir.appendingPathComponent(name)
      try data.write(to: file, options: .atomic)
      let panel = UIActivityViewController(activityItems: [file], applicationActivities: nil)
      panel.popoverPresentationController?.sourceView = view
      panel.popoverPresentationController?.sourceRect = CGRect(
        x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
      panel.completionWithItemsHandler = { _, _, _, _ in
        try? FileManager.default.removeItem(at: dir)
      }
      present(panel, animated: true)
      reply(true, nil)
    } catch { reply(nil, error.localizedDescription) }
  }

  #if RIDE_METAL
    private func startMetal() {
      send(["state": "starting"])
      guard MTLCreateSystemDefaultDevice() != nil else { return stopMetal("error") }
      let run = MetalRide(layer: surface.metal, size: surface.pixels)
      engine = run
      run.status = { [weak self, weak run] state in
        guard let self, let run, self.engine === run else { return }
        if !state.hasPrefix("tile:") { NSLog("ThreeRT display %@", state) }
        if state == "error" { self.stopMetal(state) } else { self.send(["state": state]) }
      }
      run.start()
      #if targetEnvironment(simulator)
        let timeout = 120
      #else
        let timeout = 45
      #endif
      DispatchQueue.main.asyncAfter(deadline: .now() + .seconds(timeout)) { [weak self, weak run] in
        if let run, self?.engine === run, !run.presented { self?.stopMetal("error") }
      }
    }
    private func stopMetal(_ state: String) {
      engine?.cancel()
      engine = nil
      send(["state": state])
    }
  #endif
}
