import Foundation

enum JSON: Codable, Equatable, Sendable {
    case string(String), number(Double), bool(Bool), array([JSON]), object([String: JSON]), null

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let v = try? c.decode(Bool.self) { self = .bool(v) }
        else if let v = try? c.decode(String.self) { self = .string(v) }
        else if let v = try? c.decode(Double.self) { self = .number(v) }
        else if let v = try? c.decode([JSON].self) { self = .array(v) }
        else { self = .object(try c.decode([String: JSON].self)) }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .string(let v): try c.encode(v)
        case .number(let v): try c.encode(v)
        case .bool(let v): try c.encode(v)
        case .array(let v): try c.encode(v)
        case .object(let v): try c.encode(v)
        case .null: try c.encodeNil()
        }
    }

    var text: String {
        switch self {
        case .string(let v): return v
        case .number(let v): return v.rounded() == v ? String(format: "%.0f", v) : String(v)
        case .bool(let v): return v ? "Yes" : "No"
        case .array(let v): return v.map(\.text).joined(separator: "\n")
        case .object, .null: return ""
        }
    }
    var object: [String: JSON] { if case .object(let v) = self { return v }; return [:] }
    var array: [JSON] { if case .array(let v) = self { return v }; return [] }
    var flag: Bool { self == .bool(true) || self == .number(1) }
    var integer: Int { Int(text) ?? 0 }
}

struct Record: Identifiable, Equatable {
    var fields: [String: JSON]
    var id: String { text("id") }
    var boardKey: String { text("resource") + "/" + id }
    func text(_ key: String) -> String { fields[key]?.text ?? "" }
    func flag(_ key: String) -> Bool { fields[key]?.flag ?? false }
}

enum Resource: String, CaseIterable, Identifiable {
    case contacts, appointments, projects, experiences
    var id: String { rawValue }
    var title: String {
        switch self {
        case .contacts: return "Contact leads"
        case .appointments: return "Service inquiries"
        case .projects: return "Projects"
        case .experiences: return "Experience"
        }
    }
    var icon: String {
        switch self {
        case .contacts: return "envelope"
        case .appointments: return "bubble.left.and.bubble.right"
        case .projects: return "square.stack.3d.up"
        case .experiences: return "briefcase"
        }
    }
    var editable: Bool { true }
    var isLead: Bool { self == .contacts || self == .appointments }
    func listQuery(page: Int, search: String, filter: String = "", includeBookings: Bool = false) -> [URLQueryItem] {
        var items = [URLQueryItem(name: "page", value: String(page)), URLQueryItem(name: "search", value: search)]
        if self == .appointments && !includeBookings { items.append(URLQueryItem(name: "kind", value: "requests")) }
        if !filter.isEmpty { items.append(URLQueryItem(name: "filter", value: filter)) }
        return items
    }
    func name(_ record: Record) -> String {
        record.text(self == .contacts ? "name" : self == .appointments ? "client_name" : "title")
    }
    func subtitle(_ record: Record) -> String {
        record.text(self == .contacts ? "subject" : self == .appointments ? "client_email" : self == .projects ? "category" : "company")
    }
}

struct APIError: LocalizedError {
    let status: Int
    let message: String
    var errorDescription: String? { message }
}

enum OverviewDestination: String, Identifiable, CaseIterable {
    case contacts, unread, inquiries, pending, projects, experience
    var id: String { rawValue }
    var resource: Resource {
        switch self {
        case .contacts, .unread: return .contacts
        case .inquiries, .pending: return .appointments
        case .projects: return .projects
        case .experience: return .experiences
        }
    }
    var filter: String { self == .unread ? "unread" : self == .pending ? "pending" : "" }
    var title: String {
        switch self {
        case .contacts: return "Contact leads"
        case .unread: return "Unread contacts"
        case .inquiries: return "Inquiries & bookings"
        case .pending: return "Pending requests"
        case .projects: return "Projects"
        case .experience: return "Experience"
        }
    }
}

enum StudioNavigation {
    static let home = URL(string: APIClient.origin + "/dashboard/funny-reels")!
    static func isWebsite(_ url: URL) -> Bool {
        url.scheme == "https" && url.host == "studio.shivpatel.in" && (url.port == nil || url.port == 443)
            && url.user == nil && url.password == nil
    }
    static func isExternalLink(_ url: URL) -> Bool {
        url.scheme == "https" && url.host != nil && url.user == nil && url.password == nil
    }
}

enum DashboardFeature: String, CaseIterable, Identifiable {
    case server, automations, desktop, forms, projects, experiences
    case gaming = "funny-reels", gamingV7 = "gaming-v7", jobs, ideas, knowledge, models, prompts, business, roadmap, calendar, money
    var id: String { rawValue }
    var title: String {
        switch self {
        case .server: return "Server Control"
        case .automations: return "Automation Center"
        case .desktop: return "Desktop Automation"
        case .forms: return "Forms & CRM"
        case .projects: return "Project workspace"
        case .experiences: return "Experience workspace"
        case .gaming: return "Gaming Studio"
        case .gamingV7: return "Gaming Reel V7"
        case .jobs: return "Job Hunter"
        case .ideas: return "Idea Vault"
        case .knowledge: return "Knowledge Base"
        case .models: return "AI Model Lab"
        case .prompts: return "Prompt Library"
        case .business: return "Business Hub"
        case .roadmap: return "Personal Roadmap"
        case .calendar: return "Calendar"
        case .money: return "Money"
        }
    }
    var url: URL { URL(string: APIClient.origin + "/dashboard/" + rawValue)! }
}

enum HealthReading {
    static func date(_ value: String) -> Date? {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter.date(from: value) ?? ISO8601DateFormatter().date(from: value)
    }
    static func isFresh(_ value: String, now: Date = Date()) -> Bool {
        guard let date = date(value) else { return false }
        let age = now.timeIntervalSince(date)
        return age >= -30 && age < 120
    }
    static func number(_ value: JSON?) -> Double? {
        guard case .number(let number) = value, number.isFinite, number >= 0 else { return nil }
        return number
    }
}

enum PCPowerAction: String, Identifiable, CaseIterable {
    case restart, shutdown
    var id: String { rawValue }
    var title: String { self == .restart ? "Restart" : "Shut down" }
    func payload(requestID: String) -> [String: JSON] {
        ["action": .string(rawValue), "request_id": .string(requestID), "confirmed": .bool(true)]
    }
}

struct PCPowerCapabilities {
    var fields: [String: JSON] = [:]
    func allows(_ action: PCPowerAction, now: Date = Date()) -> Bool {
        guard fields["enabled"]?.flag == true, fields[action.rawValue]?.flag == true,
              let date = HealthReading.date(fields["checked_at"]?.text ?? "") else { return false }
        let age = now.timeIntervalSince(date)
        return age >= -5 && age < 45
    }
    var message: String { fields["message"]?.text ?? "Windows power connection is not configured." }
}

// Never forward a login body or session to a redirected host or downgrade HTTPS.
final class SameOriginRedirects: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        let original = task.originalRequest?.url
        let same = request.url?.scheme == "https" && request.url?.host == original?.host && request.url?.port == original?.port
        completionHandler(same ? request : nil)
    }
}

@MainActor
final class APIClient {
    nonisolated static let origin = "https://studio.shivpatel.in"
    private let session: URLSession
    var onUnauthorized: (() -> Void)?

    init(configuration: URLSessionConfiguration = .ephemeral) {
        configuration.urlCache = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        configuration.timeoutIntervalForRequest = 30
        configuration.urlCredentialStorage = nil
        session = URLSession(configuration: configuration, delegate: SameOriginRedirects(), delegateQueue: nil)
    }

    func clearCookies() {
        session.configuration.httpCookieStorage?.cookies?.forEach {
            session.configuration.httpCookieStorage?.deleteCookie($0)
        }
    }

    var loginCookie: HTTPCookie? {
        session.configuration.httpCookieStorage?.cookies(for: URL(string: Self.origin)!)?.first { $0.name == "shiv_admin" }
    }

    func restoreCookie(_ cookie: HTTPCookie) {
        clearCookies()
        guard cookie.domain == URL(string: Self.origin)?.host, cookie.isSecure, cookie.name == "shiv_admin" else { return }
        session.configuration.httpCookieStorage?.setCookie(cookie)
    }

    func request(_ path: String, method: String = "GET", payload: [String: JSON]? = nil,
                 query: [URLQueryItem] = []) async throws -> JSON {
        var components = URLComponents(string: Self.origin + "/api/admin/" + path)!
        if !query.isEmpty { components.queryItems = query }
        var request = URLRequest(url: components.url!)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if method != "GET" {
            request.setValue(Self.origin, forHTTPHeaderField: "Origin")
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONEncoder().encode(payload ?? [:])
        }
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw APIError(status: 0, message: "The website returned an invalid response.")
        }
        let result = try? JSONDecoder().decode(JSON.self, from: data)
        guard (200..<300).contains(http.statusCode) else {
            if http.statusCode == 401 && path != "login" { clearCookies(); onUnauthorized?() }
            let message = result?.object["message"]?.text ?? "The website could not complete this request (\(http.statusCode)). Try again."
            let details = result?.object["errors"]?.object.sorted { $0.key < $1.key }
                .map { "\($0.key.replacingOccurrences(of: "_", with: " ")): \($0.value.text)" }.joined(separator: "\n") ?? ""
            throw APIError(status: http.statusCode, message: details.isEmpty ? message : message + "\n" + details)
        }
        guard let result else { throw APIError(status: http.statusCode, message: "The website did not return dashboard data. Try again later.") }
        return result
    }
}

struct EditDraft {
    let resource: Resource
    private let original: [String: JSON]
    var fields: [String: JSON]

    init(record: Record, resource: Resource) {
        self.resource = resource
        original = record.fields
        fields = record.fields
        if resource == .experiences {
            for key in ["start_date", "end_date"] {
                if case .string(let date) = fields[key] { fields[key] = .string(String(date.prefix(10))) }
            }
        }
    }

    func payload() -> [String: JSON] {
        if resource.isLead {
            let keys = resource == .contacts ? ["admin_notes", "is_read", "lead_status"] : ["admin_notes", "status", "lead_status"]
            var data = fields.filter { keys.contains($0.key) }
            data["admin_notes"] = data["admin_notes"] ?? .null
            data["lead_status"] = .string(fields["lead_status"]?.text.isEmpty == false ? fields["lead_status"]!.text : "new")
            if resource == .contacts { data["is_read"] = .bool(fields["is_read"]?.flag ?? false) }
            else { data["status"] = .string(fields["status"]?.text.isEmpty == false ? fields["status"]!.text : "pending") }
            return data
        }
        let keys = resource == .projects
            ? ["title", "description", "image", "poster", "gallery", "technologies", "github_url", "live_url", "category", "is_featured", "order"]
            : ["title", "company", "logo", "website", "location", "start_date", "end_date", "is_current", "description", "summary", "highlights", "technologies", "order"]
        var data = fields.filter { keys.contains($0.key) }
        for key in ["technologies"] + (resource == .projects ? ["gallery"] : ["highlights"]) {
            if data[key] == nil || data[key] == .null { data[key] = .array([]) }
            if case .array(let values) = data[key] {
                data[key] = .array(values.map { JSON.string($0.text.trimmingCharacters(in: .whitespacesAndNewlines)) }.filter { !$0.text.isEmpty })
            }
        }
        data["order"] = .number(Double(max(0, data["order"]?.integer ?? 0)))
        let booleanKey = resource == .projects ? "is_featured" : "is_current"
        data[booleanKey] = .bool(data[booleanKey]?.flag ?? false)
        if resource == .experiences && (data["is_current"] == .bool(true) || data["end_date"]?.text.isEmpty != false) {
            data["end_date"] = .null
        }
        return data
    }

    var hasChanges: Bool { payload() != EditDraft(record: Record(fields: original), resource: resource).payload() }
    var validation: String? {
        if resource.isLead { return nil }
        let required = resource == .projects ? ["title", "description", "category"] : ["title", "company", "start_date", "description"]
        if required.contains(where: { fields[$0]?.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty != false }) {
            return "Complete the required fields."
        }
        if resource == .experiences {
            let formatter = DateFormatter()
            formatter.calendar = Calendar(identifier: .gregorian)
            formatter.locale = Locale(identifier: "en_US_POSIX")
            formatter.dateFormat = "yyyy-MM-dd"
            formatter.isLenient = false
            let start = fields["start_date"]?.text ?? ""
            let end = fields["end_date"]?.text ?? ""
            guard start.count == 10, formatter.date(from: start) != nil else { return "Use YYYY-MM-DD for the start date." }
            if fields["is_current"]?.flag != true && !end.isEmpty {
                guard end.count == 10, formatter.date(from: end) != nil else { return "Use YYYY-MM-DD for the end date." }
                if end < start { return "End date must be on or after start date." }
            }
        }
        return nil
    }
}

let taskColumns = [("todo", "To do"), ("in_progress", "In progress"), ("review", "Review"), ("done", "Done")]
let leadColumns = [("new", "New"), ("contacted", "Contacted"), ("qualified", "Qualified"), ("closed", "Closed")]

struct TaskDraft {
    var fields: [String: JSON]
    init(record: Record?) {
        fields = record?.fields ?? ["title": .string(""), "description": .string(""), "project_name": .string(""), "status": .string("todo"), "priority": .string("normal"), "due_date": .null]
        if let value = fields["due_date"], value != .null { fields["due_date"] = .string(String(value.text.prefix(10))) }
    }
    func payload() -> [String: JSON] {
        var data = fields.filter { ["title", "description", "project_name", "status", "priority", "due_date"].contains($0.key) }
        data["due_date"] = fields["due_date"]?.text.isEmpty == false ? fields["due_date"] : .null
        if fields["id"] != nil { data["version"] = .number(Double(fields["version"]?.integer ?? 0)) }
        return data
    }
    var validation: String? {
        if fields["title"]?.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty != false { return "Enter a task title." }
        let due = fields["due_date"]?.text ?? ""
        if !due.isEmpty {
            let formatter = DateFormatter()
            formatter.locale = Locale(identifier: "en_US_POSIX")
            formatter.calendar = Calendar(identifier: .gregorian)
            formatter.dateFormat = "yyyy-MM-dd"
            formatter.isLenient = false
            if due.count != 10 || formatter.date(from: due) == nil { return "Use YYYY-MM-DD for the due date." }
        }
        return nil
    }
}
