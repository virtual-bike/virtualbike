import CoreBluetooth
import UIKit

typealias Reply = (Any?, String?) -> Void
typealias Object = [String: Any]

// Only expose the four cycling services used by the web client. All callbacks
// and CoreBluetooth operations run on the main queue, in peripheral order.
final class Bluetooth: NSObject, CBCentralManagerDelegate, CBPeripheralDelegate {
  private let allowed: [String: [String]] = [
    "1826": ["2ad2", "2acc", "2ad9"], "180d": ["2a37"], "1818": ["2a63"],
    "fc82": [2, 3, 4].map { "0000000\($0)-19ca-4651-86e5-fa29dcdd09d1" },
  ]
  private weak var presenter: UIViewController?
  private var central: CBCentralManager?
  private var scanning: String?
  private var scanReply: Reply?
  private var scanTimer: DispatchWorkItem?
  private var candidates: [UUID: CBPeripheral] = [:]
  private var selected: (CBPeripheral, String)?
  private weak var chooser: UIAlertController?
  private let emit: (Object) -> Void

  private final class Connection {
    let device: CBPeripheral
    let service: String
    var chars: [String: CBCharacteristic] = [:]
    var pending: [String: Reply] = [:]
    var timers: [String: DispatchWorkItem] = [:]
    init(_ device: CBPeripheral, _ service: String) {
      self.device = device
      self.service = service
    }
    func finish(_ key: String, _ result: Any? = true, _ error: String? = nil) {
      timers.removeValue(forKey: key)?.cancel()
      pending.removeValue(forKey: key)?(error == nil ? result : nil, error)
    }
  }
  private var connections: [UUID: Connection] = [:]

  init(_ controller: UIViewController, emit: @escaping (Object) -> Void) {
    presenter = controller
    self.emit = emit
    super.init()
  }

  func handle(_ op: String, _ body: Object, _ reply: @escaping Reply) {
    if op == "scan" {
      guard let service = body["service"] as? String, allowed[service] != nil,
        scanReply == nil
      else { return reply(nil, "Bluetooth scan unavailable.") }
      scanning = service
      scanReply = reply
      candidates.removeAll()
      selected = nil
      if let central {
        centralManagerDidUpdateState(central)
      } else {
        central = CBCentralManager(delegate: self, queue: .main)
      }
      return
    }
    guard let id = (body["id"] as? String).flatMap({ UUID(uuidString: $0) }),
      let manager = central
    else { return reply(nil, "Invalid device.") }
    if op == "connect" {
      guard let (device, service) = selected, device.identifier == id,
        service == body["service"] as? String, connections[id] == nil,
        manager.state == .poweredOn
      else { return reply(nil, "Choose an available device.") }
      selected = nil
      let c = Connection(device, service)
      connections[id] = c
      device.delegate = self
      wait(c, "connect", reply)
      manager.connect(device)
      return
    }
    guard let c = connections[id] else { return reply(nil, "Device disconnected.") }
    if op == "disconnect" {
      drop(c.device)
      return reply(true, nil)
    }
    guard let key = body["chr"] as? String, let ch = c.chars[key],
      c.pending[op + key] == nil
    else { return reply(nil, "Characteristic unavailable.") }
    switch op {
    case "notify":
      guard ch.properties.contains(.notify) || ch.properties.contains(.indicate) else {
        return reply(nil, "Notifications unavailable.")
      }
      wait(c, op + key, reply)
      c.device.setNotifyValue(true, for: ch)
    case "read" where key == "2acc":
      wait(c, op + key, reply)
      c.device.readValue(for: ch)
    case "write", "command":
      let fast = op == "command"
      guard let values = body["bytes"] as? [NSNumber], (1...20).contains(values.count),
        let first = values.first?.intValue,
        fast
          ? (key == allowed["fc82"]?[1] && c.device.canSendWriteWithoutResponse)
          : (key == "2ad9" && [0, 5, 7, 8, 17].contains(first))
      else {
        return reply(nil, "Unsupported cycling command.")
      }
      if !fast { wait(c, op + key, reply) }
      c.device.writeValue(
        Data(values.map { $0.uint8Value }), for: ch, type: fast ? .withoutResponse : .withResponse)
      if fast { reply(true, nil) }
    default: reply(nil, "Unknown operation.")
    }
  }

  private func wait(_ c: Connection, _ key: String, _ reply: @escaping Reply) {
    let timer = DispatchWorkItem { [weak self, weak c] in
      guard let c, c.pending[key] != nil else { return }
      self?.drop(c.device, "Bluetooth operation timed out.")
    }
    c.pending[key] = reply
    c.timers[key] = timer
    DispatchQueue.main.asyncAfter(deadline: .now() + (key == "connect" ? 15 : 6), execute: timer)
  }

  func centralManagerDidUpdateState(_ manager: CBCentralManager) {
    if manager.state == .unknown || manager.state == .resetting { return }
    guard manager.state == .poweredOn else {
      return close("Enable Bluetooth and allow access in Settings.")
    }
    guard let service = scanning, scanTimer == nil else { return }
    manager.scanForPeripherals(withServices: [CBUUID(string: service)])
    let timer = DispatchWorkItem { [weak self] in self?.pick() }
    scanTimer = timer
    DispatchQueue.main.asyncAfter(deadline: .now() + 4, execute: timer)
  }

  func centralManager(
    _ manager: CBCentralManager, didDiscover device: CBPeripheral,
    advertisementData: [String: Any], rssi RSSI: NSNumber
  ) {
    guard let scanning, connections[device.identifier] == nil else { return }
    let ids = advertisementData[CBAdvertisementDataServiceUUIDsKey] as? [CBUUID] ?? []
    if scanning == "1818" && ids.contains(CBUUID(string: "1826")) { return }
    candidates[device.identifier] = device
  }

  private func pick() {
    central?.stopScan()
    guard let service = scanning, let presenter, presenter.presentedViewController == nil,
      !candidates.isEmpty
    else { return finishScan(nil, "No available devices. Wake the sensor and retry.") }
    let zh = Locale.preferredLanguages.first?.hasPrefix("zh") == true
    let alert = UIAlertController(
      title: zh ? "选择蓝牙设备" : "Choose a Bluetooth device", message: nil, preferredStyle: .alert)
    chooser = alert
    for device in candidates.values.sorted(by: { ($0.name ?? "") < ($1.name ?? "") }) {
      let id = device.identifier.uuidString
      let name = device.name ?? "Bluetooth"
      alert.addAction(
        UIAlertAction(title: name + " · " + String(id.suffix(4)), style: .default) {
          [weak self] _ in
          self?.selected = (device, service)
          self?.finishScan(["id": id, "name": name], nil)
        })
    }
    alert.addAction(
      UIAlertAction(title: zh ? "取消" : "Cancel", style: .cancel) { [weak self] _ in
        self?.finishScan(nil, "Cancelled.")
      })
    presenter.present(alert, animated: true)
  }

  private func finishScan(_ value: Object?, _ error: String?) {
    scanTimer?.cancel()
    scanTimer = nil
    scanning = nil
    candidates.removeAll()
    let reply = scanReply
    scanReply = nil
    reply?(value, error)
  }

  func centralManager(_ manager: CBCentralManager, didConnect device: CBPeripheral) {
    guard let c = connections[device.identifier] else {
      return manager.cancelPeripheralConnection(device)
    }
    device.discoverServices([CBUUID(string: c.service)])
  }
  func peripheral(_ device: CBPeripheral, didDiscoverServices error: Error?) {
    guard let c = connections[device.identifier], error == nil,
      let service = device.services?.first(where: { $0.uuid == CBUUID(string: c.service) }),
      let ids = allowed[c.service]
    else { return drop(device, "Cycling service unavailable.") }
    device.discoverCharacteristics(ids.map { CBUUID(string: $0) }, for: service)
  }
  func peripheral(
    _ device: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?
  ) {
    guard let c = connections[device.identifier], error == nil,
      let chars = service.characteristics, !chars.isEmpty
    else { return drop(device, "No cycling data.") }
    for ch in chars where allowed[c.service]?.contains(ch.uuid.uuidString.lowercased()) == true {
      c.chars[ch.uuid.uuidString.lowercased()] = ch
    }
    c.finish("connect", Array(c.chars.keys))
  }
  func peripheral(
    _ device: CBPeripheral, didUpdateNotificationStateFor ch: CBCharacteristic, error: Error?
  ) {
    connections[device.identifier]?.finish(
      "notify" + ch.uuid.uuidString.lowercased(), true,
      error?.localizedDescription ?? (ch.isNotifying ? nil : "Notifications unavailable."))
  }
  func peripheral(_ device: CBPeripheral, didWriteValueFor ch: CBCharacteristic, error: Error?) {
    connections[device.identifier]?.finish(
      "write" + ch.uuid.uuidString.lowercased(), true, error?.localizedDescription)
  }
  func peripheral(_ device: CBPeripheral, didUpdateValueFor ch: CBCharacteristic, error: Error?) {
    guard let c = connections[device.identifier] else { return }
    let key = ch.uuid.uuidString.lowercased()
    if c.pending["read" + key] != nil {
      c.finish("read" + key, Array(ch.value ?? Data()), error?.localizedDescription)
    } else if error == nil, let bytes = ch.value {
      emit(["id": device.identifier.uuidString, "chr": key, "bytes": Array(bytes)])
    }
  }
  func centralManager(
    _ manager: CBCentralManager, didFailToConnect device: CBPeripheral, error: Error?
  ) {
    drop(device, error?.localizedDescription ?? "Connection failed.")
  }
  func centralManager(
    _ manager: CBCentralManager, didDisconnectPeripheral device: CBPeripheral, error: Error?
  ) {
    drop(device)
  }
  private func drop(_ device: CBPeripheral, _ reason: String = "Device disconnected.") {
    guard let c = connections.removeValue(forKey: device.identifier) else { return }
    for key in Array(c.pending.keys) { c.finish(key, nil, reason) }
    if central?.state == .poweredOn && device.state != .disconnected {
      central?.cancelPeripheralConnection(device)
    }
    emit(["id": device.identifier.uuidString, "disconnected": true])
  }
  func close(_ reason: String = "Disconnected.") {
    if central?.state == .poweredOn { central?.stopScan() }
    chooser?.dismiss(animated: false)
    finishScan(nil, reason)
    selected = nil
    for c in Array(connections.values) { drop(c.device, reason) }
  }
}
