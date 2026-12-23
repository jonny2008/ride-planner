import Foundation
import Security

/// The rider's keys for Garmin and the AI services. They stay on this iPhone and out of backups to other devices.
enum Keychain {
    private static let item: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "ride-planner", kSecAttrAccount as String: "keys"]

    static func read() -> String {
        var found: CFTypeRef?
        let query = item.merging([kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]) { $1 }
        guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess, let data = found as? Data else { return "{}" }
        return String(decoding: data, as: UTF8.self)
    }

    static func write(_ text: String) -> Bool {
        let value: [String: Any] = [kSecValueData as String: Data(text.utf8), kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        let status = SecItemUpdate(item as CFDictionary, value as CFDictionary)
        if status == errSecSuccess { return true }
        return status == errSecItemNotFound && SecItemAdd(item.merging(value) { $1 } as CFDictionary, nil) == errSecSuccess
    }
}
