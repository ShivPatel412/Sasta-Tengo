import SwiftUI
import WebKit

struct OverviewView: View {
    @EnvironmentObject private var session: DashboardSession
    @Environment(\.openURL) private var openURL
    @State private var alexaUnavailable = false
    @State private var counts: [String: JSON] = [:]
    @State private var pipeline: [JSON] = []
    @State private var loading = false
    @State private var error: String?
    @State private var confirmLogout = false
    @State private var updated: Date?
    @State private var destination: OverviewDestination?
    @State private var showHealth = false
    @State private var feature: DashboardFeature?

    var body: some View {
        NavigationStack {
            List {
                Section {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Hello, \(session.user?.text("name").isEmpty == false ? session.user!.text("name") : "Shiv")")
                            .font(.title2.bold())
                        Text("Here’s what’s happening on your website.").foregroundStyle(.secondary)
                    }.padding(.vertical, 8)
                    if session.readOnly { ReadOnlyNotice() }
                    if let notice = session.notice { Text(notice).font(.footnote).foregroundStyle(.secondary) }
                }
                Section("Home PC") {
                    Button { showHealth = true } label: {
                        Label("Server & PC health", systemImage: "waveform.path.ecg")
                    }
                    Button {
                        openURL(URL(string: "alexa://")!) { opened in
                            alexaUnavailable = !opened
                        }
                    } label: {
                        Label("Open Alexa to wake Shiv", systemImage: "desktopcomputer")
                    }
                    .accessibilityIdentifier("overview.openAlexa")
                    Text("In Alexa, turn on the device named Shiv, or ask “Alexa, turn on Shiv.” Your Echo must stay online at home. Opening Alexa does not send a wake command.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                Section("Connected workspace") {
                    Menu {
                        ForEach(DashboardFeature.allCases) { target in
                            Button(target.title) { feature = target }
                        }
                    } label: { Label("Open dashboard tools", systemImage: "square.grid.3x3") }
                }
                if let error {
                    Section { ErrorNotice(message: error); Button("Try again") { Task { await load() } } }
                }
                if loading && counts.isEmpty { ProgressView("Loading dashboard…") }
                if !counts.isEmpty {
                    Section("At a glance") {
                        metric(.contacts, key: "contacts", icon: "envelope")
                        metric(.unread, key: "unread_contacts", icon: "envelope.badge")
                        metric(.inquiries, key: "appointments", icon: "bubble.left.and.bubble.right")
                        metric(.pending, key: "pending_requests", icon: "clock")
                        metric(.projects, key: "projects", icon: "square.stack.3d.up")
                        metric(.experience, key: "experience", icon: "briefcase")
                    }
                    if !pipeline.isEmpty {
                        Section("Lead pipeline") {
                            ForEach(Array(pipeline.enumerated()), id: \.offset) { _, row in
                                LabeledContent(row.object["lead_status"]?.text.capitalized ?? "Unknown",
                                               value: row.object["total"]?.text ?? "0")
                            }
                        }
                    }
                }
                Section {
                    Label("studio.shivpatel.in", systemImage: "network")
                    if let updated { Text("Updated \(updated.formatted(date: .omitted, time: .shortened))").font(.footnote).foregroundStyle(.secondary) }
                    Button("Sign out", role: .destructive) { confirmLogout = true }.disabled(loading)
                }
            }
            .navigationTitle("Overview")
            .sheet(isPresented: $showHealth) { InfrastructureView() }
            .sheet(item: $feature) { target in GamingStudioView(feature: target, presented: true) }
            .sheet(item: $destination, onDismiss: { Task { await load() } }) { selected in
                RecordList(resource: selected.resource, filter: selected.filter,
                           includeBookings: true, presented: true, listTitle: selected.title)
            }
            .alert("Couldn’t open Alexa", isPresented: $alexaUnavailable) {
                Button("OK", role: .cancel) { }
            } message: {
                Text("Install or open the Amazon Alexa app on your iPhone, then turn on the device named Shiv.")
            }
            .refreshable { await load() }
            .task { await load() }
            .confirmationDialog("Sign out of your dashboard?", isPresented: $confirmLogout, titleVisibility: .visible) {
                Button("Sign out", role: .destructive) {
                    Task {
                        loading = true
                        defer { loading = false }
                        do { try await session.signOut() } catch { self.error = error.localizedDescription }
                    }
                }
            }
        }
    }

    private func metric(_ target: OverviewDestination, key: String, icon: String) -> some View {
        Button { destination = target } label: {
        HStack {
            Label(target.title, systemImage: icon).foregroundStyle(.primary)
            Spacer()
            Text(counts[key]?.text ?? "0").font(.title3.monospacedDigit().bold()).foregroundStyle(.indigo)
            Image(systemName: "chevron.right").font(.caption).foregroundStyle(.secondary)
        }.padding(.vertical, 3)
        }
        .accessibilityIdentifier("overview.\(target.rawValue)")
        .accessibilityHint("Opens \(target.title.lowercased())")
    }

    private func load() async {
        guard !loading else { return }
        loading = true; error = nil
        defer { loading = false }
        do {
            try await session.refreshSession()
            let data = try await session.api.request("stats").object
            counts = data["counts"]?.object ?? [:]
            pipeline = data["pipeline"]?.array ?? []
            updated = Date()
        } catch { if !Task.isCancelled { self.error = error.localizedDescription } }
    }
}

struct InfrastructureView: View {
    @EnvironmentObject private var session: DashboardSession
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var phase
    @State private var data: [String: JSON] = [:]
    @State private var loading = false
    @State private var error: String?
    @State private var alexaUnavailable = false

    var body: some View {
        NavigationStack {
            TimelineView(.periodic(from: .now, by: 10)) { tick in
                List {
                    Section("Wake home PC") {
                        Button {
                            openURL(URL(string: "alexa://")!) { alexaUnavailable = !$0 }
                        } label: { Label("Wake PC with Alexa", systemImage: "power") }
                        Text("In Alexa, turn on Shiv. Your Echo and router must stay online at home. Opening Alexa does not send the wake command.")
                            .font(.footnote).foregroundStyle(.secondary)
                        Text("Direct one-tap wake needs an independent, always-on home relay. The PC’s own server cannot wake itself while asleep.")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                    if let error { Section { ErrorNotice(message: error); Button("Try again") { Task { await load() } } } }
                    if loading && data.isEmpty { ProgressView("Reading server health…") }
                    if !data.isEmpty { healthSections(now: tick.date) }
                    Section("Dashboard connections") {
                        Link("Open ServerOS", destination: URL(string: "https://serveros.shivpatel.in")!)
                        Link("Open n8n", destination: URL(string: "https://n8n.shivpatel.in")!)
                        Text("These services have their own sign-in. Health refreshes every 30 seconds while this screen is active. A stale collector does not prove the PC is powered off.")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                }
            }
            .navigationTitle("Server & PC health")
            .toolbar { Button("Done") { dismiss() } }
            .refreshable { await load() }
            .task(id: phase) {
                guard phase == .active else { return }
                while !Task.isCancelled {
                    await load()
                    do { try await Task.sleep(for: .seconds(30)) } catch { return }
                }
            }
            .alert("Couldn’t open Alexa", isPresented: $alexaUnavailable) {
                Button("OK", role: .cancel) { }
            } message: { Text("Open or install Amazon Alexa, then turn on the device named Shiv.") }
        }
    }

    @ViewBuilder private func healthSections(now: Date) -> some View {
        let current = HealthReading.isFresh(data["checked_at"]?.text ?? "", now: now)
        let collector = data["collector"]?.object ?? [:]
        let hostFresh = current && collector["fresh"]?.flag == true && HealthReading.isFresh(collector["updated_at"]?.text ?? "", now: now)
        let cpu = data["cpu"]?.object ?? [:]
        let ram = data["ram"]?.object ?? [:]
        let gpu = data["gpu"]?.object ?? [:]
        Section("Reading status") {
            LabeledContent("Application reading", value: current ? "Recent" : "Stale")
            LabeledContent("Home PC collector", value: hostFresh ? "Recent telemetry" : "Not reporting fresh data")
            if let date = HealthReading.date(collector["updated_at"]?.text ?? "") {
                LabeledContent("PC sample", value: date.formatted(date: .abbreviated, time: .standard))
            }
            if let date = HealthReading.date(data["checked_at"]?.text ?? "") {
                LabeledContent("API checked", value: date.formatted(date: .omitted, time: .standard))
            }
        }
        Section("CPU") {
            reading("Windows home PC", value: hostFresh ? cpu["windows_host_percent"] : nil, unit: "%")
            reading("Ubuntu / WSL server", value: hostFresh ? cpu["wsl_percent"] : nil, unit: "%")
            reading("Dashboard application process", value: current ? cpu["process_percent"] : nil, unit: "%")
        }
        Section("Memory") {
            capacity("Windows RAM", used: hostFresh ? ram["windows_used_mib"] : nil, total: hostFresh ? ram["windows_total_mib"] : nil)
            capacity("WSL RAM", used: hostFresh ? ram["wsl_used_mib"] : nil, total: hostFresh ? ram["wsl_total_mib"] : nil)
            Text("Windows, WSL and application measurements cover different scopes.").font(.footnote).foregroundStyle(.secondary)
        }
        Section("GPU") {
            if hostFresh, gpu["available"]?.flag == true {
                Text(gpu["model"]?.text ?? "GPU")
                reading("Utilization", value: gpu["utilization_percent"], unit: "%")
                reading("Temperature", value: gpu["temp_c"], unit: "°C")
                capacity("Video memory", used: gpu["used_mib"], total: gpu["total_mib"])
                reading("Power", value: gpu["power_w"], unit: "W")
            } else { Text("No fresh GPU telemetry").foregroundStyle(.secondary) }
        }
        Section("Storage volumes") {
            if hostFresh && data["storage_fresh"]?.flag == true {
                ForEach(Array((data["storage_volumes"]?.array ?? []).enumerated()), id: \.offset) { _, item in
                    let row = item.object
                    VStack(alignment: .leading, spacing: 5) {
                        Text(row["mount"]?.text ?? "Volume").font(.headline)
                        Text(row["scope"]?.text ?? "Filesystem").font(.caption).foregroundStyle(.secondary)
                        reading("Used", value: row["used_gb"], unit: "GB")
                        reading("Free", value: row["free_gb"], unit: "GB")
                    }
                }
            } else { Text("No fresh storage telemetry").foregroundStyle(.secondary) }
        }
        Section("Service availability") {
            ForEach(Array((data["services"]?.array ?? []).enumerated()), id: \.offset) { _, item in
                LabeledContent(item.object["name"]?.text ?? "Service", value: current ? label(item.object["status"]?.text) : "Stale")
            }
            LabeledContent("Cloudflare tunnel", value: hostFresh ? label(data["tunnel"]?.object["status"]?.text) : "Not reporting")
            Text("A running container alone does not verify application health.").font(.footnote).foregroundStyle(.secondary)
        }
        Section("Docker containers") {
            if hostFresh {
                ForEach(Array((data["docker_containers"]?.array ?? []).enumerated()), id: \.offset) { _, item in
                    LabeledContent(item.object["name"]?.text ?? "Container", value: label(item.object["state"]?.text))
                }
            } else { Text("No fresh container telemetry").foregroundStyle(.secondary) }
        }
    }

    private func label(_ value: String?) -> String {
        guard let value, !value.isEmpty else { return "Not reported" }
        return value.replacingOccurrences(of: "_", with: " ").capitalized
    }
    private func reading(_ title: String, value: JSON?, unit: String) -> some View {
        LabeledContent(title, value: HealthReading.number(value).map { String(format: "%.1f %@", $0, unit) } ?? "Not reported")
    }
    @ViewBuilder private func capacity(_ title: String, used: JSON?, total: JSON?) -> some View {
        if let used = HealthReading.number(used), let total = HealthReading.number(total), total > 0, used <= total {
            VStack(alignment: .leading, spacing: 6) {
                LabeledContent(title, value: String(format: "%.1f / %.1f GiB", used / 1024, total / 1024))
                ProgressView(value: used, total: total).accessibilityLabel(title)
            }
        } else { LabeledContent(title, value: "Not reported") }
    }
    private func load() async {
        guard !loading else { return }
        loading = true
        defer { loading = false }
        do {
            let result = try await session.api.request("server/overview").object
            guard result["checked_at"] != nil, result["collector"] != nil else {
                throw APIError(status: 0, message: "The dashboard did not return a server-health reading.")
            }
            guard !Task.isCancelled else { return }
            data = result
            error = nil
        } catch { if !Task.isCancelled { self.error = error.localizedDescription } }
    }
}

struct GamingStudioView: View {
    @EnvironmentObject private var session: DashboardSession
    @StateObject private var browser = GamingStudioBrowser()
    var feature: DashboardFeature = .gaming
    var presented = false
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                if browser.loading { ProgressView("Loading \(feature.title)…").padding() }
                if let error = browser.error {
                    ErrorNotice(message: error).padding()
                    Button("Try again") { Task { await openStudio() } }.padding(.bottom)
                }
                GamingStudioWebView(browser: browser)
            }
            .navigationTitle(feature.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if presented { Button("Done") { dismiss() } }
                Button { Task { await openStudio() } } label: { Label("Reload \(feature.title)", systemImage: "arrow.clockwise") }
                    .disabled(browser.loading)
            }
            .task { await openStudio() }
            .onDisappear { browser.finishDialog(accepted: false) }
            .alert("Dashboard message", isPresented: Binding(
                get: { browser.dialog != nil },
                set: { if !$0 { browser.finishDialog(accepted: false) } }
            )) {
                if browser.dialog?.kind == .prompt { TextField("Response", text: $browser.dialogText) }
                if browser.dialog?.kind != .alert {
                    Button("Cancel", role: .cancel) { browser.finishDialog(accepted: false) }
                }
                Button("OK") { browser.finishDialog(accepted: true) }
            } message: { Text(browser.dialog?.message ?? "") }
        }
    }

    private func openStudio() async {
        browser.onUnauthorized = {
            session.api.clearCookies()
            session.user = nil
            session.notice = "Your session expired. Use Face ID or sign in again."
        }
        do {
            try await session.refreshSession()
            await browser.load(cookie: session.api.loginCookie, url: feature.url)
        } catch { browser.error = error.localizedDescription }
    }
}

@MainActor
final class GamingStudioBrowser: NSObject, ObservableObject, WKNavigationDelegate, WKUIDelegate {
    struct Dialog {
        enum Kind { case alert, confirm, prompt }
        let kind: Kind
        let message: String
        let reply: (String?) -> Void
    }
    @Published var dialog: Dialog?
    @Published var dialogText = ""
    @Published var loading = false
    @Published var error: String?
    var onUnauthorized: (() -> Void)?
    let webView: WKWebView

    override init() {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        configuration.allowsInlineMediaPlayback = true
        webView = WKWebView(frame: .zero, configuration: configuration)
        super.init()
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
    }

    func load(cookie: HTTPCookie?, url: URL = StudioNavigation.home) async {
        error = nil
        guard StudioNavigation.isWebsite(url), let cookie, cookie.isSecure, cookie.domain == "studio.shivpatel.in",
              cookie.name == "shiv_admin", cookie.expiresDate.map({ $0 > Date() }) != false else {
            error = "Sign in again to open your dashboard."
            return
        }
        loading = true
        await webView.configuration.websiteDataStore.httpCookieStore.setCookie(cookie)
        guard !Task.isCancelled else { loading = false; return }
        webView.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData))
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if StudioNavigation.isWebsite(url) {
            if url.path == "/dashboard/login" {
                decisionHandler(.cancel)
                loading = false
                onUnauthorized?()
            } else { decisionHandler(.allow) }
        } else {
            decisionHandler(.cancel)
            if action.navigationType == .linkActivated && StudioNavigation.isExternalLink(url) {
                UIApplication.shared.open(url)
            }
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if response.isForMainFrame, let http = response.response as? HTTPURLResponse, http.statusCode >= 400 {
            decisionHandler(.cancel)
            loading = false
            if http.statusCode == 401 { onUnauthorized?() }
            else { error = "The dashboard returned HTTP \(http.statusCode). Try refreshing." }
        } else { decisionHandler(.allow) }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { loading = false }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { failed(error) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { failed(error) }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        loading = false
        error = "The dashboard stopped loading. Tap Try again to reload."
    }
    private func failed(_ failure: Error) {
        guard (failure as NSError).code != NSURLErrorCancelled else { return }
        loading = false
        error = failure.localizedDescription
    }
    func finishDialog(accepted: Bool) {
        let pending = dialog
        dialog = nil
        pending?.reply(accepted ? dialogText : nil)
    }
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        finishDialog(accepted: false)
        dialogText = ""
        dialog = Dialog(kind: .alert, message: message, reply: { _ in completionHandler() })
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        finishDialog(accepted: false)
        dialogText = ""
        dialog = Dialog(kind: .confirm, message: message, reply: { completionHandler($0 != nil) })
    }
    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        finishDialog(accepted: false)
        dialogText = defaultText ?? ""
        dialog = Dialog(kind: .prompt, message: prompt, reply: completionHandler)
    }
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, StudioNavigation.isExternalLink(url) {
            if StudioNavigation.isWebsite(url) { webView.load(action.request) }
            else { UIApplication.shared.open(url) }
        }
        return nil
    }
}

struct GamingStudioWebView: UIViewRepresentable {
    let browser: GamingStudioBrowser
    func makeUIView(context: Context) -> WKWebView { browser.webView }
    func updateUIView(_ view: WKWebView, context: Context) { }
    static func dismantleUIView(_ view: WKWebView, coordinator: ()) { view.stopLoading() }
}

struct ResourceSwitcher: View {
    let resources: [Resource]
    let title: String
    @State private var selection = Resource.contacts
    init(resources: [Resource], title: String) {
        self.resources = resources; self.title = title
        _selection = State(initialValue: resources.first ?? .contacts)
    }
    var body: some View {
        RecordList(resource: selection, picker: AnyView(
            Picker(title, selection: $selection) {
                ForEach(resources) { Text($0.title).tag($0) }
            }.pickerStyle(.segmented)
        ))
        .id(selection)
    }
}

enum BoardKind: String {
    case tasks, crm
    var columns: [(String, String)] { self == .tasks ? taskColumns : leadColumns }
    var statusKey: String { self == .tasks ? "status" : "lead_status" }
    var title: String { self == .tasks ? "Project tasks" : "Lead CRM" }
}

struct TaskBoardView: View { var body: some View { KanbanBoardView(kind: .tasks) } }
struct CRMView: View { var body: some View { KanbanBoardView(kind: .crm) } }

struct KanbanBoardView: View {
    @EnvironmentObject private var session: DashboardSession
    let kind: BoardKind
    @State private var records: [Record] = []
    @State private var total = 0
    @State private var page = 0
    @State private var search = ""
    @State private var loading = false
    @State private var saving = false
    @State private var error: String?
    @State private var editing: Record?
    @State private var requestID = UUID()

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if session.readOnly { ReadOnlyNotice() }
                    if let error { ErrorNotice(message: error); Button("Refresh board") { Task { await load(reset: true) } } }
                    if loading && records.isEmpty { ProgressView("Loading board…") }
                    Text(kind == .tasks ? "Drag tasks between columns or use Move to. Tap a card to edit." : "Both lead sources, one pipeline. Tap a card for details and CRM editing.")
                        .font(.footnote).foregroundStyle(.secondary)
                    ScrollView(.horizontal) {
                        HStack(alignment: .top, spacing: 16) {
                            ForEach(kind.columns, id: \.0) { status, title in
                                VStack(alignment: .leading, spacing: 12) {
                                    HStack {
                                        Text(title).font(.headline)
                                        Spacer()
                                        Text(String(records.filter { stage($0) == status }.count)).foregroundStyle(.secondary)
                                    }
                                    ForEach(records.filter { stage($0) == status }, id: \.boardKey) { record in
                                        card(record)
                                    }
                                    if !records.contains(where: { stage($0) == status }) {
                                        Text("No loaded cards").font(.footnote).foregroundStyle(.secondary).padding(.vertical, 28)
                                    }
                                    Spacer(minLength: 8)
                                }
                                .padding(16).frame(width: 300, alignment: .topLeading)
                                .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 18))
                                .dropDestination(for: String.self) { items, _ in
                                    guard !session.readOnly, !saving, let key = items.first,
                                          let record = records.first(where: { $0.boardKey == key }), stage(record) != status else { return false }
                                    Task { await move(record, to: status) }
                                    return true
                                }
                            }
                        }.padding(.bottom, 6)
                    }
                    Text("Showing \(records.count) of \(total). Column counts reflect loaded cards.").font(.caption).foregroundStyle(.secondary)
                    if records.count < total {
                        Button("Load more cards") { Task { await load(reset: false) } }.disabled(loading || saving)
                    }
                }.padding()
            }
            .navigationTitle(kind.title)
            .searchable(text: $search, prompt: kind == .tasks ? "Search tasks or project names" : "Search leads")
            .toolbar {
                if kind == .tasks {
                    Button { editing = Record(fields: [:]) } label: { Label("Add task", systemImage: "plus") }
                        .disabled(session.readOnly || saving)
                }
            }
            .refreshable { await load(reset: true) }
            .task(id: search) {
                do { try await Task.sleep(for: .milliseconds(300)); await load(reset: true) } catch { }
            }
            .sheet(item: $editing) { record in
                if kind == .tasks {
                    TaskForm(record: record.id.isEmpty ? nil : record) { Task { await load(reset: true) } }
                } else {
                    NavigationStack {
                        RecordDetail(resource: Resource(rawValue: record.text("resource")) ?? .contacts, initial: record,
                                     onSave: { Task { await load(reset: true) } })
                    }
                }
            }
        }
    }

    private func stage(_ record: Record) -> String {
        record.text(kind.statusKey).isEmpty ? kind.columns[0].0 : record.text(kind.statusKey)
    }
    private func card(_ record: Record) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Button { editing = record } label: {
                VStack(alignment: .leading, spacing: 6) {
                    Text(kind == .tasks ? record.text("title") : record.text("name")).font(.headline).foregroundStyle(.primary)
                    if kind == .tasks {
                        if !record.text("project_name").isEmpty { Text(record.text("project_name")).font(.subheadline) }
                        if !record.text("description").isEmpty { Text(record.text("description")).lineLimit(3).font(.footnote).foregroundStyle(.secondary) }
                        Label(record.text("priority").capitalized + " priority", systemImage: "flag")
                            .font(.caption).foregroundStyle(record.text("priority") == "high" ? .red : .secondary)
                        if !record.text("due_date").isEmpty { Text("Due " + String(record.text("due_date").prefix(10))).font(.caption) }
                    } else {
                        Text(record.text("email")).font(.subheadline).foregroundStyle(.secondary)
                        Text(record.text("resource") == "contacts" ? "Contact form" : "Service inquiry / booking").font(.caption)
                        if !record.text("summary").isEmpty { Text(record.text("summary")).lineLimit(3).font(.footnote).foregroundStyle(.secondary) }
                    }
                }.frame(maxWidth: .infinity, alignment: .leading)
            }.buttonStyle(.plain)
            Menu {
                ForEach(kind.columns, id: \.0) { key, title in
                    Button(title) { Task { await move(record, to: key) } }.disabled(stage(record) == key)
                }
            } label: { Label("Move to", systemImage: "arrow.right") }.font(.footnote).disabled(session.readOnly || saving || loading)
        }
        .padding(14).background(Color(.systemBackground), in: RoundedRectangle(cornerRadius: 12))
        .draggable(session.readOnly || saving ? "" : record.boardKey)
    }
    private func move(_ record: Record, to stage: String) async {
        guard !saving, !session.readOnly else { return }
        saving = true; error = nil
        defer { saving = false }
        do {
            let path = kind == .tasks ? "tasks/\(record.id)" : "crm/\(record.text("resource"))/\(record.id)"
            let payload: [String: JSON] = kind == .tasks
                ? ["status": .string(stage), "version": .number(Double(record.fields["version"]?.integer ?? 0))]
                : ["lead_status": .string(stage)]
            _ = try await session.api.request(path, method: "PATCH", payload: payload)
            await load(reset: true)
        } catch { self.error = error.localizedDescription }
    }
    private func load(reset: Bool) async {
        if !reset && loading { return }
        let token = UUID(); requestID = token
        loading = true; error = nil
        defer { if requestID == token { loading = false } }
        let next = reset ? 1 : page + 1
        if reset { records = []; page = 0; total = 0 }
        do {
            let result = try await session.api.request(kind.rawValue, query: [URLQueryItem(name: "page", value: String(next)), URLQueryItem(name: "search", value: search)]).object
            guard token == requestID, !Task.isCancelled else { return }
            let incoming = (result["data"]?.array ?? []).map { Record(fields: $0.object) }
            let keys = Set(records.map(\.boardKey))
            records += incoming.filter { !keys.contains($0.boardKey) }
            total = result["count"]?.integer ?? records.count
            page = next
        } catch { if token == requestID && !Task.isCancelled { self.error = error.localizedDescription } }
    }
}

struct WorkflowView: View {
    @EnvironmentObject private var session: DashboardSession
    @AppStorage("hiddenWorkflowIDs") private var hiddenIDs = "[]"
    @State private var workflows: [Record] = []
    @State private var runs: [JSON] = []
    @State private var loading = false
    @State private var busy = false
    @State private var error: String?
    @State private var notice: String?
    @State private var confirmation: Record?
    @State private var pending: (workflow: Record, requestId: String)?
    @State private var managing = false
    @State private var monitoringAvailable = false
    private var hidden: Set<String> { Set((try? JSONDecoder().decode([String].self, from: Data(hiddenIDs.utf8))) ?? []) }
    private var visible: [Record] { workflows.filter { !hidden.contains($0.id) } }

    var body: some View {
        NavigationStack {
            List {
                if session.readOnly { ReadOnlyNotice() }
                if let error { ErrorNotice(message: error) }
                if let notice { Text(notice).font(.callout) }
                if loading { ProgressView("Loading workflows…") }
                if let pending {
                    Button("Check last request") { Task { await run(pending.workflow, requestId: pending.requestId) } }.disabled(busy || session.readOnly)
                }
                if !loading && workflows.isEmpty {
                    ContentUnavailableView("No connected workflows", systemImage: "arrow.triangle.branch",
                                           description: Text("Connect authenticated production webhooks on the server to enable execution."))
                }
                if !workflows.isEmpty && visible.isEmpty { Text("All workflows are hidden. Use Manage visible workflows to show them.").font(.callout) }
                if !monitoringAvailable && !workflows.isEmpty { Text("Live workflow monitoring is unavailable. Showing the last synced list and configured execution hooks.").font(.footnote).foregroundStyle(.secondary) }
                ForEach(visible) { workflow in
                    Section {
                        Text(workflow.text("name")).font(.headline)
                        if !workflow.flag("runnable") { Text("Execution webhook is not connected.").font(.footnote).foregroundStyle(.secondary) }
                        Button { confirmation = workflow } label: { Label(busy ? "Sending…" : "Run workflow", systemImage: "play.fill") }
                            .disabled(busy || session.readOnly || !workflow.flag("runnable") || pending != nil)
                    }
                }
                if !runs.isEmpty {
                    Section {
                        ForEach(Array(runs.enumerated()), id: \.offset) { _, row in
                            VStack(alignment: .leading, spacing: 4) {
                                Text(workflows.first { $0.id == row.object["workflow_id"]?.text }?.text("name") ?? row.object["workflow_id"]?.text ?? "Workflow").font(.headline)
                                Text(row.object["state"]?.text.capitalized ?? "Unknown").font(.subheadline)
                                Text(row.object["created_at"]?.text ?? "").font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    } header: { Text("Recent execution requests") } footer: { Text("Accepted means n8n acknowledged the trigger. Check n8n for workflow completion.") }
                }
                Button("Refresh workflows") { Task { await load() } }.disabled(loading || busy)
            }
            .navigationTitle("Workflows")
            .toolbar { Button { managing = true } label: { Label("Manage visible workflows", systemImage: "line.3.horizontal.decrease") } }
            .sheet(isPresented: $managing) {
                NavigationStack {
                    List {
                        Section { Text("Choose the workflows shown on this iPhone. New workflows appear automatically until you hide them.").font(.footnote).foregroundStyle(.secondary) }
                        ForEach(workflows) { workflow in
                            Toggle(workflow.text("name"), isOn: Binding(get: { !hidden.contains(workflow.id) }, set: { show in
                                var next = hidden
                                if show { next.remove(workflow.id) } else { next.insert(workflow.id) }
                                hiddenIDs = String(data: (try? JSONEncoder().encode(next.sorted())) ?? Data("[]".utf8), encoding: .utf8) ?? "[]"
                            }))
                        }
                        Button("Show all workflows") { hiddenIDs = "[]" }
                    }
                    .navigationTitle("Visible workflows").navigationBarTitleDisplayMode(.inline)
                    .toolbar { Button("Done") { managing = false } }
                }
            }
            .task { await load() }
            .refreshable { await load() }
            .confirmationDialog("Run \(confirmation?.text("name") ?? "workflow") now? This executes its configured actions in n8n.",
                                isPresented: Binding(get: { confirmation != nil }, set: { if !$0 { confirmation = nil } }), titleVisibility: .visible) {
                if let workflow = confirmation {
                    Button("Run workflow") { confirmation = nil; Task { await run(workflow, requestId: UUID().uuidString.lowercased()) } }
                }
            }
        }
    }
    private func load() async {
        guard !loading else { return }
        loading = true
        defer { loading = false }
        do {
            let result = try await session.api.request("workflows").object
            workflows = (result["data"]?.array ?? []).map { Record(fields: $0.object) }
            runs = result["runs"]?.array ?? []
            monitoringAvailable = result["monitoringAvailable"]?.flag ?? false
            error = nil
        } catch { self.error = error.localizedDescription }
    }
    private func run(_ workflow: Record, requestId: String) async {
        guard !busy, !session.readOnly else { return }
        busy = true; error = nil; notice = nil
        pending = (workflow, requestId)
        defer { busy = false }
        do {
            let result = try await session.api.request("workflows/\(workflow.id)/run", method: "POST", payload: ["requestId": .string(requestId)])
            switch result.object["state"]?.text {
            case "accepted": notice = "n8n accepted this execution request. Check n8n for completion."
            case "rejected": notice = "n8n rejected the execution request. Check the webhook configuration."
            default: notice = "The acknowledgement is uncertain. Check n8n before starting another run."
            }
            pending = nil
            await load()
        } catch { self.error = error.localizedDescription + " Use Check last request to safely repeat the same request ID." }
    }
}

struct RecordList: View {
    @EnvironmentObject private var session: DashboardSession
    @Environment(\.dismiss) private var dismiss
    let resource: Resource
    var picker: AnyView? = nil
    var filter = ""
    var includeBookings = false
    var presented = false
    var listTitle: String? = nil
    @State private var records: [Record] = []
    @State private var search = ""
    @State private var page = 0
    @State private var total = 0
    @State private var loading = false
    @State private var error: String?
    @State private var requestID = UUID()

    var body: some View {
        NavigationStack {
            List {
                if let picker { Section { picker } }
                if session.readOnly && resource.editable { Section { ReadOnlyNotice() } }
                if let error {
                    Section { ErrorNotice(message: error); Button("Try again") { Task { await load(reset: true) } }.disabled(loading) }
                }
                if loading && records.isEmpty { ProgressView("Loading…") }
                if !loading && records.isEmpty && error == nil {
                    ContentUnavailableView(search.isEmpty ? "No \(resource.title.lowercased()) yet" : "No results",
                                           systemImage: resource.icon,
                                           description: Text(search.isEmpty ? "Your website’s records will appear here." : "Try another search."))
                }
                ForEach(records) { record in
                    NavigationLink {
                        RecordDetail(resource: resource, initial: record, onSave: { Task { await load(reset: true) } })
                    } label: {
                        VStack(alignment: .leading, spacing: 5) {
                            HStack {
                                Text(resource.name(record)).font(.headline)
                                if resource == .contacts && !record.flag("is_read") {
                                    Text("Unread").font(.caption2.bold()).foregroundStyle(.indigo)
                                }
                            }
                            Text(resource.subtitle(record)).font(.subheadline).foregroundStyle(.secondary).lineLimit(2)
                            if !record.text("lead_status").isEmpty {
                                Text(record.text("lead_status").capitalized).font(.caption).foregroundStyle(.secondary)
                            }
                        }.padding(.vertical, 5)
                    }
                }
                if records.count < total {
                    Button { Task { await load(reset: false) } } label: {
                        HStack { Spacer(); if loading { ProgressView() } else { Text("Load more (\(records.count) of \(total))") }; Spacer() }
                    }.disabled(loading)
                }
            }
            .navigationTitle(listTitle ?? resource.title)
            .toolbar {
                if presented { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            }
            .searchable(text: $search, prompt: "Search \(resource.title.lowercased())")
            .refreshable { await load(reset: true) }
            .task(id: search) {
                do { try await Task.sleep(for: .milliseconds(300)); await load(reset: true) } catch { }
            }
        }
    }

    private func load(reset: Bool) async {
        if !reset && loading { return }
        let token = UUID()
        requestID = token
        loading = true; error = nil
        let next = reset ? 1 : page + 1
        if reset { records = []; total = 0; page = 0 }
        defer { if requestID == token { loading = false } }
        do {
            let query = resource.listQuery(page: next, search: search, filter: filter, includeBookings: includeBookings)
            let response = try await session.api.request(resource.rawValue, query: query).object
            guard requestID == token, !Task.isCancelled else { return }
            let incoming = (response["data"]?.array ?? []).map { Record(fields: $0.object) }
            let existing = reset ? [] : records
            let ids = Set(existing.map(\.id))
            records = existing + incoming.filter { !ids.contains($0.id) }
            total = response["count"]?.integer ?? records.count
            page = next
        } catch {
            if requestID == token && !Task.isCancelled { self.error = error.localizedDescription }
        }
    }
}

struct RecordDetail: View {
    @EnvironmentObject private var session: DashboardSession
    let resource: Resource
    let initial: Record
    let onSave: () -> Void
    @State private var current: Record?
    @State private var editing: Record?
    @State private var loading = false
    @State private var error: String?
    private var record: Record { current ?? initial }

    var body: some View {
        List {
            if let error { ErrorNotice(message: error); Button("Try again") { Task { await load() } } }
            if loading { ProgressView("Refreshing…") }
            if session.readOnly && resource.editable { ReadOnlyNotice() }
            Section {
                Text(resource.name(record)).font(.title2.bold())
                Text(resource.subtitle(record)).foregroundStyle(.secondary)
            }
            ForEach(record.fields.keys.sorted().filter { !hidden.contains($0) }, id: \.self) { key in
                if let value = record.fields[key], value != .null, !value.text.isEmpty || !value.object.isEmpty {
                    Section(Self.label(key)) { JSONDetail(value: value) }
                }
            }
        }
        .navigationTitle(resource.isLead ? "Lead details" : "Details")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if resource.editable {
                Button("Edit") { editing = record }
                    .disabled(session.readOnly || loading || current == nil || error != nil)
                    .accessibilityIdentifier("record.edit")
            }
        }
        .task { await load() }
        .refreshable { await load() }
        .sheet(item: $editing) { item in
            if resource.isLead {
                LeadEditor(record: item, resource: resource) { onSave(); Task { await load() } }
            } else {
                RecordEditor(record: item, resource: resource) { onSave(); Task { await load() } }
            }
        }
    }

    private var hidden: Set<String> {
        ["id", "title", resource == .contacts ? "name" : "client_name", "poster_url", "gallery_urls"]
    }
    static func label(_ key: String) -> String {
        let words = key.replacingOccurrences(of: "_", with: " ")
            .replacingOccurrences(of: "([a-z])([A-Z])", with: "$1 $2", options: .regularExpression)
        return words.capitalized.replacingOccurrences(of: "Url", with: "URL")
    }
    private func load() async {
        guard !loading else { return }
        loading = true; error = nil
        defer { loading = false }
        do {
            let result = try await session.api.request("\(resource.rawValue)/\(initial.id)").object
            guard let first = result["data"]?.array.first else { throw APIError(status: 404, message: "This record is no longer available.") }
            current = Record(fields: first.object)
        } catch { self.error = error.localizedDescription }
    }
}

struct JSONDetail: View {
    let value: JSON
    var body: some View {
        if !value.object.isEmpty {
            ForEach(value.object.keys.sorted(), id: \.self) { key in
                VStack(alignment: .leading, spacing: 4) {
                    Text(RecordDetail.label(key)).font(.caption).foregroundStyle(.secondary)
                    // Form submissions have one object level; retain unknown nested values for inspection.
                    Text(display(value.object[key] ?? .null)).textSelection(.enabled)
                }
            }
        } else { Text(display(value)).textSelection(.enabled) }
    }
    private func display(_ json: JSON) -> String {
        if case .object(let fields) = json {
            return fields.keys.sorted().map { "\(RecordDetail.label($0)): \(display(fields[$0]!))" }.joined(separator: "\n")
        }
        if case .array(let values) = json { return values.map(display).joined(separator: "\n") }
        return json == .null ? "—" : json.text
    }
}
