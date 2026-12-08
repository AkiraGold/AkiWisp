import AppKit

@MainActor
final class StatusBarController: NSObject {
  private let statusItem: NSStatusItem
  private let token: String
  private let port: UInt16

  init(token: String, port: UInt16) {
    self.token = token
    self.port = port
    statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    super.init()

    if let button = statusItem.button {
      let image = NSImage(
        systemSymbolName: "sparkles",
        accessibilityDescription: "AkiWisp Bridge"
      )
      image?.isTemplate = true
      button.image = image
      button.toolTip = "AkiWisp Bridge \(BridgeVersion.current)"
    }

    statusItem.menu = buildMenu()
  }

  private func buildMenu() -> NSMenu {
    let menu = NSMenu()
    menu.addItem(
      withTitle: "AkiWisp Bridge \(BridgeVersion.current)",
      action: nil,
      keyEquivalent: ""
    ).isEnabled = false

    let model = ChatEngine.availabilityMessage()
    menu.addItem(
      withTitle: "Model: \(model)",
      action: nil,
      keyEquivalent: ""
    ).isEnabled = false

    menu.addItem(
      withTitle: "Listening on 127.0.0.1:\(port)",
      action: nil,
      keyEquivalent: ""
    ).isEnabled = false

    menu.addItem(.separator())

    let copy = menu.addItem(
      withTitle: "Copy bridge token",
      action: #selector(copyToken),
      keyEquivalent: "c"
    )
    copy.target = self

    let quit = menu.addItem(
      withTitle: "Quit AkiWisp Bridge",
      action: #selector(quit),
      keyEquivalent: "q"
    )
    quit.target = self

    return menu
  }

  @objc private func copyToken() {
    NSPasteboard.general.clearContents()
    NSPasteboard.general.setString(token, forType: .string)
  }

  @objc private func quit() {
    NSApp.terminate(nil)
  }
}
