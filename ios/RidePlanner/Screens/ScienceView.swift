import SwiftUI

/// What each recommendation rests on. The words come from shared/science.js, so both apps say the same.
struct ScienceView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        List {
            Section { Text("What each recommendation rests on, how strong the evidence is, and which parts are our own judgement.") } footer: { Text(ScienceText.caution) }
            if let science = model.science {
                Section("Recommendations") {
                    ForEach(science.topics) { topic in
                        NavigationLink { TopicView(id: topic.id) } label: {
                            VStack(alignment: .leading, spacing: 4) { Text(topic.title).fontWeight(.semibold); EvidenceLevel(level: topic.level) }.padding(.vertical, 2)
                        }
                    }
                }
                Section {
                    ForEach(ScienceText.order, id: \.self) { level in
                        VStack(alignment: .leading, spacing: 4) { EvidenceLevel(level: level); Text(science.levels[level]?.last ?? "").font(.subheadline).foregroundStyle(.secondary) }.accessibilityElement(children: .combine)
                    }
                } header: { Text("How strong the evidence is") } footer: { Text("Papers were found through PubMed and checked in \(science.checked). Several are pooled reviews of earlier studies.") }
            } else { ProgressView().frame(maxWidth: .infinity) }
        }
        .navigationTitle("The science").navigationBarTitleDisplayMode(.inline)
        .task { await model.loadScience() }
    }
}

struct TopicView: View {
    @Environment(AppModel.self) private var model
    let id: String

    var body: some View {
        List {
            if let topic = model.science?.topics.first(where: { $0.id == id }) {
                Section {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(topic.title).font(.heading).accessibilityAddTraits(.isHeader)
                        EvidenceLevel(level: topic.level)
                        if let who = topic.who { Text("Studied in: \(who)").font(.subheadline).foregroundStyle(.secondary) }
                    }
                    .padding(.vertical, 4)
                }
                Section("What the app does") { Text(topic.does) }
                if let found = topic.found { Section("What studies found") { Text(found) } }
                Section { Text(topic.unsure) } header: { Text("What we can’t be sure of") } footer: { if topic.sources.isEmpty { Text(ScienceText.caution) } }
                if !topic.sources.isEmpty {
                    Section {
                        ForEach(topic.sources) { source in
                            if let url = URL(string: source.url) {
                                Link(destination: url) {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text("\(source.authors), \(String(source.year))").fontWeight(.semibold)
                                        Text(source.about).foregroundStyle(Color.primary)
                                        Text(source.full ? "Full paper checked" : "Only the summary checked").font(.footnote).foregroundStyle(Color.secondary)
                                    }
                                }
                            }
                        }
                    } header: { Text("Sources") } footer: { Text(ScienceText.caution) }
                }
            } else { ProgressView().frame(maxWidth: .infinity) }
        }
        .navigationTitle("The science").navigationBarTitleDisplayMode(.inline)
        .task { await model.loadScience() }
    }
}

/// Three bars, filled by how good the evidence is, with the words beside them.
private struct EvidenceLevel: View {
    @Environment(AppModel.self) private var model
    let level: String

    var body: some View {
        HStack(spacing: 8) {
            HStack(spacing: 3) {
                ForEach(0..<3, id: \.self) { n in Capsule().fill(n < (["weak": 1, "some": 2, "good": 3][level] ?? 0) ? Color.fitness : Color.busy).frame(width: 14, height: 6) }
            }
            .accessibilityHidden(true)
            Text(model.science?.levels[level]?.first ?? "").font(.subheadline)
        }
    }
}

private enum ScienceText {
    static let order = ["good", "some", "weak", "ours"]
    static let caution = "Most studies are small, and many of the people in them were trained men. Results may differ for you. None of this is medical advice. If you feel unwell, stop and get help."
}
