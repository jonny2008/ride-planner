import Foundation
import SQLite3

/// The planner's SQLite file. Rows travel as JSON, because that is what the planning code reads.
final class Database {
    private var db: OpaquePointer?
    private static let copy = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

    init(url: URL) throws {
        guard sqlite3_open(url.path, &db) == SQLITE_OK else { throw PlannerError(message: "Your plan couldn’t be opened.") }
        sqlite3_busy_timeout(db, 3000)
    }
    deinit { sqlite3_close(db) }

    func run(mode: String, sql: String, arguments: String) -> String {
        if mode == "exec" { return sqlite3_exec(db, sql, nil, nil, nil) == SQLITE_OK ? "{}" : failure() }
        var statement: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { return failure() }
        defer { sqlite3_finalize(statement) }
        let values = (try? JSONSerialization.jsonObject(with: Data(arguments.utf8))) as? [Any] ?? []
        for (index, value) in values.enumerated() { bind(value, to: statement, at: Int32(index + 1)) }

        var rows: [[String: Any]] = []
        while true {
            switch sqlite3_step(statement) {
            case SQLITE_ROW:
                if mode == "rows" { rows.append(row(statement)) }
            case SQLITE_DONE:
                return text(mode == "rows" ? ["rows": rows] : ["changes": Int(sqlite3_changes(db)), "lastInsertRowid": Int(sqlite3_last_insert_rowid(db))])
            default:
                return failure()
            }
        }
    }

    private func bind(_ value: Any, to statement: OpaquePointer?, at index: Int32) {
        switch value {
        case let text as String: sqlite3_bind_text(statement, index, text, -1, Self.copy)
        case let number as NSNumber:
            if number.doubleValue == number.doubleValue.rounded(), abs(number.doubleValue) < 9e15 { sqlite3_bind_int64(statement, index, number.int64Value) } else { sqlite3_bind_double(statement, index, number.doubleValue) }
        default: sqlite3_bind_null(statement, index)
        }
    }

    private func row(_ statement: OpaquePointer?) -> [String: Any] {
        var out: [String: Any] = [:]
        for column in 0..<sqlite3_column_count(statement) {
            let name = String(cString: sqlite3_column_name(statement, column))
            switch sqlite3_column_type(statement, column) {
            case SQLITE_INTEGER: out[name] = Int(sqlite3_column_int64(statement, column))
            case SQLITE_FLOAT: out[name] = sqlite3_column_double(statement, column)
            case SQLITE_NULL: out[name] = NSNull()
            default: out[name] = sqlite3_column_text(statement, column).map { String(cString: $0) } ?? ""
            }
        }
        return out
    }

    private func failure() -> String { text(["error": String(cString: sqlite3_errmsg(db))]) }
    private func text(_ value: [String: Any]) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: value) else { return #"{"error":"unreadable row"}"# }
        return String(decoding: data, as: UTF8.self)
    }
}
