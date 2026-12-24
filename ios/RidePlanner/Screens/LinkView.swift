import AVFoundation
import SwiftUI

/// Links this iPhone to the computer app, and shows how syncing is going.
struct LinkView: View {
    @Environment(AppModel.self) private var model
    @State private var keep = "computer"
    @State private var scanning = false
    @State private var code = ""
    @State private var working = false
    @State private var stopping = false

    var body: some View {
        Page {
            if let link = model.link, link.on { linked(link) } else { unlinked }
            Section {} footer: { Footnote("Your plan, goals, settings, check-ins, rides, sleep, HRV and calendar events go both ways, straight from one device to the other and locked with a key only they have. Nothing is kept online. Keys, chat and the places in your calendar stay where they are. Data from a service connected on one device is shown on both, and is removed from the other the next time they meet after you disconnect it or stop syncing.\n\nIf you use the AI on one device, it is sent the times of events from both, and their names only if you turned that on. What an AI may use is set on each device.") }
        }
        .navigationTitle("Sync with your computer").navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $scanning) { ScanSheet { found in scanning = false; pair(found) } }
        .confirmationDialog("Each device keeps its own plan from now on. Data from services connected only on the computer is removed from this iPhone.", isPresented: $stopping, titleVisibility: .visible) { Button("Stop syncing", role: .destructive) { Task { await model.unpair() } } }
    }

    @ViewBuilder private func linked(_ link: Link) -> some View {
        Section {
            LabeledContent("Linked to", value: link.name ?? "Your computer")
            if let at = link.at { LabeledContent("Last synced", value: Date(timeIntervalSince1970: at / 1000).formatted(.relative(presentation: .named))) }
            if let error = link.error { Text(error).foregroundStyle(Color.hard) }
            Button("Sync now") { working = true; Task { await model.syncNow(); working = false } }.disabled(working)
            Button("Stop syncing", role: .destructive) { stopping = true }
        } footer: { Footnote("It syncs by itself while \(Product.name) is open on both and they are on the same Wi-Fi. If it can’t find your computer, check that Local Network is on for \(Product.name) in the Settings app.") }
    }
    @ViewBuilder private var unlinked: some View {
        Section {
            Picker("Keep the plan from", selection: $keep) { Text("My computer").tag("computer"); Text("This iPhone").tag("phone") }.pickerStyle(.inline).labelsHidden()
        } header: { Heading("Which plan do you want to keep?") } footer: { Footnote("It replaces the plan on the other one. Rides from both are kept.") }
        Section {
            if working { HStack(spacing: 10) { ProgressView(); Text("Linking") } } else {
                Button("Scan the code on my computer") { scanning = true }
                HStack { TextField("Or paste the code", text: $code).textInputAutocapitalization(.never).autocorrectionDisabled(); Button("Link") { pair(code) }.disabled(code.isEmpty) }
            }
        } footer: { Footnote("On your computer, open \(Product.name), then Settings, Sync with your iPhone, Link my iPhone. Both need to be on the same Wi-Fi. When iOS asks about devices on your local network, allow it.") }
    }
    private func pair(_ text: String) { working = true; Task { if await model.pair(text, keep: keep) { code = "" }; working = false } }
}

private struct ScanSheet: View {
    let found: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @State private var allowed: Bool?

    var body: some View {
        NavigationStack {
            Group {
                if allowed == true { Scanner(found: found).ignoresSafeArea(edges: .bottom).accessibilityLabel("Camera. Point it at the code on your computer.") }
                else if allowed == false {
                    VStack(spacing: 16) {
                        Text("The camera is off for \(Product.name). Turn it on in Settings, or copy the code on your computer and paste it here.").multilineTextAlignment(.center)
                        Button("Open Settings") { if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) } }.buttonStyle(.outlined)
                    }.padding(24)
                } else { ProgressView() }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.page)
            .navigationTitle("Scan the code").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
            .task { allowed = AVCaptureDevice.default(for: .video) == nil ? false : await AVCaptureDevice.requestAccess(for: .video) }
        }
    }
}

/// The camera, looking only for LegRoom's own codes. Pictures are never kept.
private struct Scanner: UIViewControllerRepresentable {
    let found: (String) -> Void
    func makeUIViewController(context: Context) -> ScanController { ScanController(found) }
    func updateUIViewController(_ controller: ScanController, context: Context) {}
}
private final class ScanController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    private let found: (String) -> Void
    private let session = AVCaptureSession()
    private let work = DispatchQueue(label: "camera")
    private var preview: AVCaptureVideoPreviewLayer?
    private var told = false

    init(_ found: @escaping (String) -> Void) { self.found = found; super.init(nibName: nil, bundle: nil) }
    @available(*, unavailable) required init?(coder: NSCoder) { fatalError("Not used") }

    override func viewDidLoad() {
        super.viewDidLoad()
        guard let camera = AVCaptureDevice.default(for: .video), let input = try? AVCaptureDeviceInput(device: camera), session.canAddInput(input) else { return }
        session.addInput(input)
        let output = AVCaptureMetadataOutput()
        guard session.canAddOutput(output) else { return }
        session.addOutput(output)
        output.setMetadataObjectsDelegate(self, queue: .main)
        output.metadataObjectTypes = [.qr]
        let layer = AVCaptureVideoPreviewLayer(session: session)
        layer.videoGravity = .resizeAspectFill
        view.layer.addSublayer(layer)
        preview = layer
        work.async { [session] in session.startRunning() }
    }
    override func viewDidLayoutSubviews() { super.viewDidLayoutSubviews(); preview?.frame = view.bounds }
    override func viewWillDisappear(_ animated: Bool) { super.viewWillDisappear(animated); work.async { [session] in session.stopRunning() } }

    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject], from connection: AVCaptureConnection) {
        guard !told, let text = objects.compactMap({ ($0 as? AVMetadataMachineReadableCodeObject)?.stringValue }).first(where: { $0.hasPrefix("legroom:") }) else { return }
        told = true
        found(text)
    }
}
