import Foundation
import Security

enum TokenStore {
  private static let service = "com.akiwisp.bridge"
  private static let account = "bridge-token"

  static func loadOrCreate() throws -> String {
    if let existing = try load() {
      return existing
    }
    let token = UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased()
    try save(token)
    return token
  }

  static func load() throws -> String? {
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: account,
      kSecReturnData as String: true,
      kSecMatchLimit as String: kSecMatchLimitOne,
    ]
    var item: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &item)
    if status == errSecItemNotFound {
      return nil
    }
    guard status == errSecSuccess, let data = item as? Data,
          let token = String(data: data, encoding: .utf8)
    else {
      throw BridgeError.keychain("Unable to read bridge token (\(status))")
    }
    return token
  }

  static func save(_ token: String) throws {
    let data = Data(token.utf8)
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: account,
    ]
    SecItemDelete(query as CFDictionary)
    var add = query
    add[kSecValueData as String] = data
    add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
    let status = SecItemAdd(add as CFDictionary, nil)
    guard status == errSecSuccess else {
      throw BridgeError.keychain("Unable to store bridge token (\(status))")
    }
  }
}

enum BridgeError: Error, CustomStringConvertible {
  case keychain(String)
  case badRequest(String)
  case unauthorized
  case modelUnavailable(String)
  case internalError(String)

  var description: String {
    switch self {
    case .keychain(let message),
         .badRequest(let message),
         .modelUnavailable(let message),
         .internalError(let message):
      return message
    case .unauthorized:
      return "Unauthorized"
    }
  }

  var statusCode: Int {
    switch self {
    case .badRequest: return 400
    case .unauthorized: return 401
    case .modelUnavailable: return 503
    case .keychain, .internalError: return 500
    }
  }
}
