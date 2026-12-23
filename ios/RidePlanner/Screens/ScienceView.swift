import SwiftUI

/// What each recommendation rests on. The words come from shared/science.js, so both apps say the same.
struct ScienceView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        Page {
            Section { Text("What each recommendation rests on, how strong the evidence is, and which parts are our own judgement.") } footer: { Footnote(ScienceText.caution) }
            if let science = model.science {
                Section(header: Heading("Recommendations")) {
                    ForEach(science.topics) { topic in
                        NavigationLink { TopicView(id: topic.id) } label: {
                            VStack(alignment: .leading, spacing: 4) { Text(topic.title).font(.strong); EvidenceLevel(level: topic.level) }.padding(.vertical, 2)
                        }
                    }
                }
                Section {
                    ForEach(ScienceText.order, id: \.self) { level in
                        VStack(alignment: .leading, spacing: 4) { EvidenceLevel(level: level); Text(science.levels[level]?.last ?? "").font(.small).foregroundStyle(Color.mute) }.accessibilityElement(children: .combine)
                    }
                } header: { Heading("How strong the evidence is") } footer: { Footnote("Papers were found through PubMed and checked in \(science.checked). Several are pooled reviews of earlier studies.") }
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
        Page {
            if let topic = model.science?.topics.first(where: { $0.id == id }) {
                Section {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(topic.title).font(.heading).accessibilityAddTraits(.isHeader)
                        EvidenceLevel(level: topic.level)
                        if let who = topic.who { Text("Studied in: \(who)").font(.small).foregroundStyle(Color.mute) }
                    }
                    .padding(.vertical, 4)
                }
                Section(header: Heading("What the app does")) { Text(topic.does) }
                if let found = topic.found { Section(header: Heading("What studies found")) { Text(found) } }
                Section { Text(topic.unsure) } header: { Heading("What we can’t be sure of") } footer: { if topic.sources.isEmpty { Text(ScienceText.caution) } }
                if !topic.sources.isEmpty {
                    Section {
                        ForEach(topic.sources) { source in
                            if let url = URL(string: source.url) {
                                Link(destination: url) {
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text("\(source.authors), \(String(source.year))").font(.strong)
                                        Text(source.about).foregroundStyle(Color.ink)
                                        Text(source.full ? "Full paper checked" : "Only the summary checked").font(.note).foregroundStyle(Color.mute)
                                    }
                                }
                            }
                        }
                    } header: { Heading("Sources") } footer: { Footnote(ScienceText.caution) }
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
                ForEach(0..<3, id: \.self) { n in Capsule().fill(n < (["weak": 1, "some": 2, "good": 3][level] ?? 0) ? Color.hard : Color.rule).frame(width: 14, height: 6) }
            }
            .accessibilityHidden(true)
            Text(model.science?.levels[level]?.first ?? "").font(.small)
        }
    }
}

private enum ScienceText {
    static let order = ["good", "some", "weak", "ours"]
    static let caution = "Most studies are small, and many of the people in them were trained men. Results may differ for you. None of this is medical advice. If you feel unwell, stop and get help."
}
