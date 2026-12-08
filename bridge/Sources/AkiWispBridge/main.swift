import AppKit
import Foundation

setbuf(stdout, nil)
setbuf(stderr, nil)

let port = UInt16(ProcessInfo.processInfo.environment["BRIDGE_PORT"] ?? "") ?? 8791
let lan = ["1", "true", "yes", "on"].contains(
  (ProcessInfo.processInfo.environment["BRIDGE_LAN"] ?? "").lowercased()
)
let serviceName =
  ProcessInfo.processInfo.environment["BRIDGE_NAME"]
  ?? Host.current().localizedName
  ?? "AkiWisp-Bridge"

do {
  let envToken = ProcessInfo.processInfo.environment["BRIDGE_TOKEN"]?
    .trimmingCharacters(in: .whitespacesAndNewlines)
  let token: String
  var minted = false
  if let envToken, !envToken.isEmpty {
    token = envToken
  } else if let existing = try TokenStore.load() {
    token = existing
  } else {
    token = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
    try TokenStore.save(token)
    minted = true
  }
  print("AkiWisp Bridge \(BridgeVersion.current)")
  if minted {
    print("New bridge token (use menu bar → Copy bridge token if the model is available):")
    print(token)
  } else {
    print("Bridge token loaded (Keychain or BRIDGE_TOKEN). Check the menu bar for model status.")
  }
  fflush(stdout)
  ToolRuntime.token = token
  if let api = ProcessInfo.processInfo.environment["AKI_WISP_API_URL"]?
    .trimmingCharacters(in: .whitespacesAndNewlines), !api.isEmpty
  {
    ToolRuntime.apiBase = api.replacingOccurrences(
      of: "/$",
      with: "",
      options: .regularExpression
    )
  }
  print("Tool proxy → \(ToolRuntime.apiBase)/api/bridge/tools")
  print("Model: \(ChatEngine.availabilityMessage())")
  fflush(stdout)

  let server = HTTPServer(
    port: port,
    lan: lan,
    token: token,
    serviceName: serviceName.replacingOccurrences(of: " ", with: "-")
  )
  try server.start()

  let app = NSApplication.shared
  app.setActivationPolicy(.accessory)

  // Retain menu-bar controller for the process lifetime.
  let statusBar = MainActor.assumeIsolated {
    StatusBarController(token: token, port: port)
  }
  withExtendedLifetime(statusBar) {
    let modelStatus = ChatEngine.availabilityMessage()
    let modelOk = ChatEngine.modelAvailable
    if minted || !modelOk {
      let alert = NSAlert()
      alert.messageText = "AkiWisp Bridge \(BridgeVersion.current)"
      if modelOk {
        alert.informativeText = """
        Look for the sparkles icon in the menu bar (near battery / Wi-Fi).

        Check model status there. Use Copy bridge token, then paste it in AkiWisp → Connections → Apple on-device → Pair bridge.

        Token (same as menu):
        \(token)
        """
        alert.alertStyle = .informational
      } else {
        alert.informativeText = """
        Apple Intelligence is not available on this Mac (\(modelStatus)).

        The bridge still runs in the menu bar so you can confirm that. No need to pair it in AkiWisp - on-device chat will not work here.
        """
        alert.alertStyle = .warning
      }
      alert.addButton(withTitle: "OK")
      app.activate(ignoringOtherApps: true)
      alert.runModal()
    }
    app.run()
  }
} catch {
  fputs("Bridge failed: \(error)\n", stderr)
  exit(1)
}
