import Foundation
import Network

final class Loopback {
  private let queue = DispatchQueue(label: "org.virtualbike.bundle")
  private var listener: NWListener?
  private let files = Resources(root: Bundle.main.resourceURL!.appendingPathComponent("Web"))

  func start(_ ready: @escaping (String?) -> Void) throws {
    let parameters = NWParameters.tcp
    parameters.requiredLocalEndpoint = .hostPort(
      host: "127.0.0.1", port: NWEndpoint.Port(rawValue: Resources.port)!)
    parameters.allowLocalEndpointReuse = true
    let server = try NWListener(using: parameters)
    listener = server
    server.stateUpdateHandler = { state in
      switch state {
      case .ready: DispatchQueue.main.async { ready(nil) }
      case .failed(let error): DispatchQueue.main.async { ready(error.localizedDescription) }
      default: break
      }
    }
    server.newConnectionHandler = { [weak self] connection in
      guard let self else { return }
      connection.start(queue: self.queue)
      self.queue.asyncAfter(deadline: .now() + 15) { [weak connection] in connection?.cancel() }
      self.read(connection, Data())
    }
    server.start(queue: queue)
  }

  private func read(_ connection: NWConnection, _ previous: Data) {
    connection.receive(minimumIncompleteLength: 1, maximumLength: 16384) {
      data, _, finished, error in
      guard let data, error == nil, previous.count + data.count <= 16384 else {
        return connection.cancel()
      }
      let buffer = previous + data
      guard let end = buffer.range(of: Data("\r\n\r\n".utf8)) else {
        if finished { return connection.cancel() }
        return self.read(connection, buffer)
      }
      let request = String(decoding: buffer[..<end.lowerBound], as: UTF8.self)
      connection.send(
        content: self.files.response(request),
        completion: .contentProcessed { _ in connection.cancel() })
    }
  }
  deinit { listener?.cancel() }
}
