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
  if minted {
    print("New bridge token (copy once into API .env as AKI_WISP_BRIDGE_TOKEN):")
    print(token)
  } else {
    print(
      "Bridge token loaded (Keychain or BRIDGE_TOKEN). Match AKI_WISP_BRIDGE_TOKEN in API .env."
    )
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
  RunLoop.main.run()
} catch {
  fputs("Bridge failed: \(error)\n", stderr)
  exit(1)
}
