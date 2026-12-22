import SwiftUI
import WebKit
import LocalAuthentication

private extension View {
    func workspaceSurface() -> some View {
        padding(18)
            .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 20))
    }
}

struct OverviewView: View {
    @EnvironmentObject private var session: DashboardSession
    @State private var counts: [String: JSON] = [:]
    @State private var pipeline: [JSON] = []
    @State private var loading = false
    @State private var error: String?
    @State private var confirmLogout = false
    @State private var updated: Date?
    @State private var destination: OverviewDestination?
    @State private var feature: DashboardFeature?
    @State private var workspace: Workspace?
    private enum Workspace: String, Identifiable {
        case crm, tasks, portfolio, workflows
        var id: String { rawValue }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Welcome, \(session.user?.text("name").isEmpty == false ? session.user!.text("name") : "Shiv").")
                            .font(.title3.weight(.medium))
                        Text("A little clarity for your day.").foregroundStyle(.secondary)
                    }.padding(.top, 4)
                    if session.readOnly { ReadOnlyNotice() }
                    if let notice = session.notice { Text(notice).font(.footnote).foregroundStyle(.secondary) }
                    if let error {
                        VStack(alignment: .leading, spacing: 12) {
                            ErrorNotice(message: error)
                            Button("Try again") { Task { await load() } }
                        }.workspaceSurface()
                    }
                    if loading && counts.isEmpty { ProgressView("Loading your workspace…") }
                    LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 12) {
                        metric(.contacts, key: "contacts", icon: "envelope", note: .unread, noteKey: "unread_contacts", noteLabel: "unread")
                        metric(.inquiries, key: "appointments", icon: "bubble.left.and.bubble.right", note: .pending, noteKey: "pending_requests", noteLabel: "pending")
                        metric(.projects, key: "projects", icon: "square.stack.3d.up")
                        metric(.experience, key: "experience", icon: "briefcase")
                    }
                    VStack(alignment: .leading, spacing: 14) {
                        Text("WORKSPACE").font(.caption.weight(.semibold)).tracking(1.4).foregroundStyle(.secondary)
                        VStack(spacing: 0) {
                            tool("Leads & CRM", detail: "Contacts, inquiries and follow-ups", icon: "person.2") { workspace = .crm }
                            Divider()
                            tool("Tasks", detail: "Your projects, one step at a time", icon: "checklist") { workspace = .tasks }
                            Divider()
                            tool("Gaming Studio", detail: "Executions, reels and publishing", icon: "gamecontroller") { feature = .gaming }
                            Divider()
                            tool("Portfolio", detail: "Projects and experience", icon: "square.stack") { workspace = .portfolio }
                            Divider()
                            Menu {
                                Button("Workflows") { workspace = .workflows }
                                ForEach(DashboardFeature.allCases) { target in
                                    Button(target.title) { feature = target }
                                }
                            } label: {
                                HStack {
                                    Image(systemName: "square.grid.2x2").frame(width: 25)
                                    Text("All dashboard tools")
                                    Spacer()
                                    Image(systemName: "chevron.down").font(.caption).foregroundStyle(.secondary)
                                }.padding(.vertical, 16).contentShape(Rectangle())
                            }
                        }.workspaceSurface()
                    }
                    if !pipeline.isEmpty {
                        VStack(alignment: .leading, spacing: 16) {
                            Text("Lead pipeline").font(.subheadline.weight(.semibold))
                            HStack(alignment: .top, spacing: 10) {
                                ForEach(["new", "contacted", "qualified", "closed"], id: \.self) { stage in
                                    VStack(alignment: .leading, spacing: 6) {
                                        Text(pipeline.first { $0.object["lead_status"]?.text == stage }?.object["total"]?.text ?? "0")
                                            .font(.title3.weight(.semibold)).monospacedDigit()
                                        Text(stage.capitalized).font(.caption2).foregroundStyle(.secondary)
                                    }.frame(maxWidth: .infinity, alignment: .leading)
                                }
                            }
                        }.workspaceSurface()
                    }
                    if let updated {
                        Text("Updated \(updated.formatted(date: .omitted, time: .shortened)) · Pull to refresh")
                            .font(.caption).foregroundStyle(.secondary).frame(maxWidth: .infinity)
                    }
                }.padding(20)
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("Dashboard")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                Menu {
                    Text("studio.shivpatel.in")
                    Button("Sign out", role: .destructive) { confirmLogout = true }.disabled(loading)
                } label: { Image(systemName: "person.crop.circle").font(.title3) }
                .accessibilityLabel("Account")
            }
            .sheet(item: $feature) { target in GamingStudioView(feature: target, presented: true) }
            .sheet(item: $workspace) { target in
                Group {
                    switch target {
                    case .crm: CRMView()
                    case .tasks: TaskBoardView()
                    case .portfolio: PortfolioView()
                    case .workflows: WorkflowView()
                    }
                }.presentationDragIndicator(.visible)
            }
            .sheet(item: $destination, onDismiss: { Task { await load() } }) { selected in
                RecordList(resource: selected.resource, filter: selected.filter,
                           includeBookings: true, presented: true, listTitle: selected.title)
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

    private func metric(_ target: OverviewDestination, key: String, icon: String,
                        note: OverviewDestination? = nil, noteKey: String = "", noteLabel: String = "") -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Button { destination = target } label: {
                VStack(alignment: .leading, spacing: 12) {
                    Image(systemName: icon).font(.body).frame(height: 22).foregroundStyle(.secondary)
                    Text(counts[key]?.text ?? "—").font(.largeTitle.weight(.semibold)).monospacedDigit()
                    Text(target.title).font(.subheadline).foregroundStyle(.secondary).multilineTextAlignment(.leading)
                }.frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
            }
            .accessibilityIdentifier("overview.\(target.rawValue)")
            if let note {
                Button { destination = note } label: {
                    HStack(spacing: 4) {
                        Text("\(counts[noteKey]?.text ?? "—") \(noteLabel)").font(.caption)
                        Image(systemName: "arrow.up.right").font(.system(size: 9, weight: .medium))
                    }.frame(minHeight: 44)
                }.accessibilityIdentifier("overview.\(note.rawValue)")
            }
        }.frame(maxWidth: .infinity, minHeight: 150, alignment: .topLeading).workspaceSurface()
    }

    private func tool(_ title: String, detail: String, icon: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 14) {
                Image(systemName: icon).font(.title3).frame(width: 25)
                VStack(alignment: .leading, spacing: 4) {
                    Text(title).font(.subheadline.weight(.medium))
                    Text(detail).font(.caption).foregroundStyle(.secondary)
                }
                Spacer(minLength: 4)
                Image(systemName: "chevron.right").font(.caption).foregroundStyle(.tertiary)
            }.padding(.vertical, 16).contentShape(Rectangle())
        }.buttonStyle(.plain)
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
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var phase
    var isActive = true
    @State private var data: [String: JSON] = [:]
    @State private var loading = false
    @State private var error: String?
    @State private var alexaUnavailable = false
    @State private var showPowerSetup = false
    @State private var healthScope = 0
    @State private var power = PCPowerCapabilities()
    @State private var confirmingPower: PCPowerAction?
    @State private var powerBusy = false
    @State private var powerContext: LAContext?
    @State private var powerState = ""
    @State private var powerMessage: String?
    @State private var clearPowerStatus = false
    @AppStorage("pcPowerPendingID") private var pendingPowerID = ""
    @AppStorage("pcPowerPendingAction") private var pendingPowerAction = ""
    @AppStorage("pcPowerPendingAt") private var pendingPowerAt = 0.0

    var body: some View {
        NavigationStack {
            TimelineView(.periodic(from: .now, by: 10)) { tick in
                List {
                    Section {
                        HStack(spacing: 18) {
                            Image(systemName: "desktopcomputer").font(.system(size: 34, weight: .light))
                                .frame(width: 68, height: 68)
                                .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 20))
                            VStack(alignment: .leading, spacing: 7) {
                                Text("Shiv").font(.title2.weight(.semibold))
                                Text("Windows PC · Ubuntu server").font(.caption).foregroundStyle(.secondary)
                                Text(collectorIsFresh(now: tick.date) ? "Reporting health" : "Waiting for a fresh reading")
                                    .font(.caption.weight(.medium))
                            }
                        }.padding(.vertical, 8)
                    }
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 8, leading: 0, bottom: 8, trailing: 0))
                    Section {
                        HStack(spacing: 10) {
                            powerButton("Start", icon: "power", detail: "via Alexa", available: true) {
                                openURL(URL(string: "alexa://")!) { alexaUnavailable = !$0 }
                            }
                            powerButton("Restart", icon: "arrow.clockwise", detail: power.allows(.restart, now: tick.date) ? "Connected" : "Setup needed",
                                        available: power.allows(.restart, now: tick.date) && !session.readOnly && !powerBusy && pendingPowerID.isEmpty) { confirmingPower = .restart }
                            powerButton("Shut down", icon: "power.circle", detail: power.allows(.shutdown, now: tick.date) ? "Connected" : "Setup needed",
                                        available: power.allows(.shutdown, now: tick.date) && !session.readOnly && !powerBusy && pendingPowerID.isEmpty) { confirmingPower = .shutdown }
                        }.padding(.vertical, 4)
                        Text("Start opens Alexa; turn on Shiv there. Restart and shutdown require confirmation and Face ID or your device passcode.")
                            .font(.caption).foregroundStyle(.secondary)
                        if !power.fields.isEmpty && !power.allows(.restart, now: tick.date) {
                            Text(power.message).font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    if !pendingPowerID.isEmpty || powerMessage != nil {
                        Section("Power request") {
                            Text(powerMessage ?? "A previous power request needs checking. It will not be resubmitted automatically.")
                                .font(.footnote)
                            if !pendingPowerID.isEmpty {
                                Button("Check request status") { Task { await checkPowerStatus() } }.disabled(powerBusy)
                                if ["failed", "expired", "simulated"].contains(powerState) || tick.date.timeIntervalSince1970 - pendingPowerAt > 60 {
                                    Button("Clear status") { clearPowerStatus = true }.disabled(powerBusy)
                                }
                            }
                        }
                    }
                    Section {
                        Picker("Health view", selection: $healthScope) {
                            Text("PC health").tag(0)
                            Text("Server health").tag(1)
                        }.pickerStyle(.segmented)
                    }.listRowBackground(Color.clear).listRowInsets(EdgeInsets())
                    if let error { Section { ErrorNotice(message: error); Button("Try again") { Task { await load() } } } }
                    if loading && data.isEmpty { ProgressView("Reading server health…") }
                    if !data.isEmpty { healthSections(now: tick.date) }
                    Section("Connections") {
                        Link("Open ServerOS", destination: URL(string: "https://serveros.shivpatel.in")!)
                        Link("Open n8n", destination: URL(string: "https://n8n.shivpatel.in")!)
                    }
                    Text("Refreshes every 30 seconds. Missing readings don’t confirm the PC is off.")
                        .font(.caption).foregroundStyle(.secondary).listRowBackground(Color.clear)
                }.listSectionSpacing(.compact)
            }
            .navigationTitle("PC")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                Button { Task { await load() } } label: { Image(systemName: "arrow.clockwise") }
                    .disabled(loading).accessibilityLabel("Refresh health")
                Button { showPowerSetup = true } label: { Image(systemName: "info.circle") }
                    .accessibilityLabel("Power control setup")
            }
            .refreshable { await load() }
            .task(id: isActive && phase == .active) {
                guard isActive, phase == .active else { return }
                while !Task.isCancelled {
                    await load()
                    do { try await Task.sleep(for: .seconds(30)) } catch { return }
                }
            }
            .alert("Couldn’t open Alexa", isPresented: $alexaUnavailable) {
                Button("OK", role: .cancel) { }
            } message: { Text("Open or install Amazon Alexa, then turn on the device named Shiv.") }
            .sheet(isPresented: $showPowerSetup) { PowerSetupView() }
            .onDisappear { powerContext?.invalidate(); powerContext = nil }
            .confirmationDialog("\(confirmingPower?.title ?? "Power action") Shiv?",
                                isPresented: Binding(get: { confirmingPower != nil }, set: { if !$0 { confirmingPower = nil } }),
                                titleVisibility: .visible, presenting: confirmingPower) { action in
                Button("\(action.title) PC", role: .destructive) {
                    confirmingPower = nil
                    Task { await sendPower(action) }
                }
                Button("Cancel", role: .cancel) { confirmingPower = nil }
            } message: { _ in
                Text("Save your work first. This can interrupt every workflow and server on this PC. Windows may block the action if an application needs attention.")
            }
            .confirmationDialog("Clear this request status?", isPresented: $clearPowerStatus, titleVisibility: .visible) {
                Button("Clear status") {
                    pendingPowerID = ""; pendingPowerAction = ""; pendingPowerAt = 0
                    powerState = ""; powerMessage = nil
                }
            } message: { Text("This does not cancel a request already accepted by Windows. Check the PC before requesting another action.") }
        }
    }

    @ViewBuilder private func healthSections(now: Date) -> some View {
        let current = HealthReading.isFresh(data["checked_at"]?.text ?? "", now: now)
        let collector = data["collector"]?.object ?? [:]
        let hostFresh = current && collector["fresh"]?.flag == true && HealthReading.isFresh(collector["updated_at"]?.text ?? "", now: now)
        let cpu = data["cpu"]?.object ?? [:]
        let ram = data["ram"]?.object ?? [:]
        let gpu = data["gpu"]?.object ?? [:]
        if healthScope == 0 {
        Section("Windows PC") {
            reading("CPU", value: hostFresh ? cpu["windows_host_percent"] : nil, unit: "%")
            capacity("Memory", used: hostFresh ? ram["windows_used_mib"] : nil, total: hostFresh ? ram["windows_total_mib"] : nil)
        }
        Section("GPU") {
            if hostFresh, gpu["available"]?.flag == true {
                Text(gpu["model"]?.text ?? "GPU")
                reading("Utilization", value: gpu["utilization_percent"], unit: "%")
                reading("Temperature", value: gpu["temp_c"], unit: "°C")
                capacity("Video memory", used: gpu["used_mib"], total: gpu["total_mib"])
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
        } else {
        Section("Ubuntu server") {
            reading("CPU", value: hostFresh ? cpu["wsl_percent"] : nil, unit: "%")
            capacity("Memory", used: hostFresh ? ram["wsl_used_mib"] : nil, total: hostFresh ? ram["wsl_total_mib"] : nil)
            reading("Dashboard process CPU", value: current ? cpu["process_percent"] : nil, unit: "%")
        }
        Section("Service availability") {
            ForEach(Array((data["services"]?.array ?? []).enumerated()), id: \.offset) { _, item in
                LabeledContent(item.object["name"]?.text ?? "Service", value: current ? label(item.object["status"]?.text) : "Stale")
            }
            LabeledContent("Cloudflare tunnel", value: hostFresh ? label(data["tunnel"]?.object["status"]?.text) : "Not reporting")
            Text("A running container alone does not verify application health.").font(.footnote).foregroundStyle(.secondary)
        }
        Section("Docker containers") {
            DisclosureGroup("Reported containers") {
            if hostFresh {
                ForEach(Array((data["docker_containers"]?.array ?? []).enumerated()), id: \.offset) { _, item in
                    LabeledContent(item.object["name"]?.text ?? "Container", value: label(item.object["state"]?.text))
                }
            } else { Text("No fresh container telemetry").foregroundStyle(.secondary) }
            }
        }
        }
        Section {
            DisclosureGroup("Reading details") {
                LabeledContent("Application reading", value: current ? "Recent" : "Stale")
                LabeledContent("PC collector", value: hostFresh ? "Recent" : "Not reporting")
                if let date = HealthReading.date(collector["updated_at"]?.text ?? "") {
                    LabeledContent("PC sample", value: date.formatted(date: .abbreviated, time: .standard))
                }
                if let date = HealthReading.date(data["checked_at"]?.text ?? "") {
                    LabeledContent("API checked", value: date.formatted(date: .omitted, time: .standard))
                }
            }
        }
    }

    private func collectorIsFresh(now: Date) -> Bool {
        let collector = data["collector"]?.object ?? [:]
        return HealthReading.isFresh(data["checked_at"]?.text ?? "", now: now) && collector["fresh"]?.flag == true
            && HealthReading.isFresh(collector["updated_at"]?.text ?? "", now: now)
    }
    private func powerButton(_ title: String, icon: String, detail: String, available: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 9) {
                Image(systemName: icon).font(.title2.weight(.light))
                Text(title).font(.caption.weight(.medium))
                Text(detail).font(.caption2).foregroundStyle(.secondary)
            }.frame(maxWidth: .infinity, minHeight: 94).contentShape(Rectangle())
        }.buttonStyle(.plain).disabled(!available)
            .foregroundStyle(available ? Color.primary : Color.secondary)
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
        async let healthRead = session.api.request("server/overview")
        async let powerRead = session.api.request("pc-power")
        do {
            let result = try await healthRead.object
            guard result["checked_at"] != nil, result["collector"] != nil else {
                throw APIError(status: 0, message: "The dashboard did not return a server-health reading.")
            }
            guard !Task.isCancelled else { return }
            data = result
            error = nil
        } catch { if !Task.isCancelled { self.error = error.localizedDescription } }
        do {
            let result = try await powerRead.object
            if !Task.isCancelled { power = PCPowerCapabilities(fields: result) }
        } catch { if !Task.isCancelled { power = PCPowerCapabilities() } }
        if !pendingPowerID.isEmpty && !Task.isCancelled { _ = await checkPowerStatus() }
    }

    private func sendPower(_ action: PCPowerAction) async {
        guard !powerBusy, pendingPowerID.isEmpty, !session.readOnly, power.allows(action) else { return }
        powerBusy = true
        let context = LAContext()
        powerContext = context
        defer { powerBusy = false; if powerContext === context { powerContext = nil } }
        do {
            let accepted = try await context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Confirm \(action.title.lowercased()) of your home PC.")
            guard accepted, powerContext === context else { return }
            let id = UUID().uuidString.lowercased()
            pendingPowerID = id; pendingPowerAction = action.rawValue; pendingPowerAt = Date().timeIntervalSince1970
            let response = try await session.api.request("pc-power", method: "POST", payload: action.payload(requestID: id))
            showPowerResult(response)
            for _ in 0..<8 where powerState == "queued" {
                try await Task.sleep(for: .milliseconds(500))
                guard powerContext === context else { return }
                if !(await checkPowerStatus()) { break }
            }
        } catch {
            if (error as NSError).domain == LAError.errorDomain {
                powerMessage = "Authentication cancelled or failed. No power request was submitted."
            } else {
                powerMessage = pendingPowerID.isEmpty ? error.localizedDescription : "The request could not be confirmed. Check its status before requesting another power action."
            }
        }
    }

    private func checkPowerStatus() async -> Bool {
        guard !pendingPowerID.isEmpty else { return false }
        do {
            let response = try await session.api.request("pc-power", query: [URLQueryItem(name: "request_id", value: pendingPowerID)])
            showPowerResult(response)
            return true
        } catch {
            powerMessage = "Request status is unavailable. Nothing was resubmitted. Check the PC before clearing this status."
            return false
        }
    }

    private func showPowerResult(_ response: JSON) {
        guard response.object["request_id"]?.text == pendingPowerID,
              response.object["action"]?.text == pendingPowerAction else {
            powerMessage = "The request acknowledgement did not match. Check the PC before trying another action."
            return
        }
        powerState = response.object["state"]?.text ?? "uncertain"
        switch powerState {
        case "queued": powerMessage = "Waiting for Windows. This request expires after 45 seconds."
        case "accepted": powerMessage = "Windows accepted the power request. Completion is not verified; the PC may go offline."
        case "failed": powerMessage = "Windows could not accept this power request."
        case "expired": powerMessage = "The request expired. No new command will be sent."
        case "simulated": powerMessage = "Dry-run only. No Windows power command was executed."
        default: powerMessage = "The outcome is uncertain. Check the PC before requesting another action."
        }
    }
}

private struct PowerSetupView: View {
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            List {
                Section("Start") {
                    Label("Available through Alexa", systemImage: "power")
                    Text("Tap Start, then turn on Shiv in Alexa. Your Echo and router must stay online. A direct start button needs an independent home wake relay.")
                        .foregroundStyle(.secondary)
                }
                Section("Restart & shut down") {
                    Label("Windows connection needed", systemImage: "lock")
                    Text("These buttons activate only when the Windows power worker reports ready. Each request needs confirmation and Face ID or the device passcode. The worker accepts only restart or shutdown, and does not force-close applications.")
                        .foregroundStyle(.secondary)
                }
                Section {
                    Text("If the buttons show Setup needed, the worker or its private queue has not been connected. No power request is sent from this setup screen.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
            .navigationTitle("Power controls").navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Done") { dismiss() } }
        }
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
                                    Text("Unread").font(.caption2.bold()).foregroundStyle(.primary)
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
