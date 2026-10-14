@preconcurrency import AVFoundation
import CommanderASR
import Foundation

/// studio-asr <media-file> [--model-dir DIR]
///
/// Prints one JSON object on one line: {"text", "duration", "words": [{"text", "start", "end", "confidence"}]}.
/// Nothing else is written to stdout; the speech runtime's own messages are sent to stderr.
/// Accepts any audio or video file AVFoundation can read. Errors go to stderr with exit code 1.

struct Word: Encodable {
    var text: String
    var start: Double
    var end: Double
    var confidence: Float
}

struct Output: Encodable {
    var text: String
    var duration: Double
    var words: [Word]
}

enum CLIError: LocalizedError {
    case usage(String)
    case noAudio(String)
    case noModel

    var errorDescription: String? {
        switch self {
        case .usage(let message): message
        case .noAudio(let path): "No readable audio track in \(path)"
        case .noModel: "Parakeet model not found. Download it in Voice Commander (Models), or pass --model-dir."
        }
    }
}

let sampleRate = 16_000.0

func defaultModelDirectory() -> URL? {
    let fileManager = FileManager.default
    var candidates: [URL] = []
    if let override = ProcessInfo.processInfo.environment["STUDIO_ASR_MODEL_DIR"], !override.isEmpty {
        candidates.append(URL(fileURLWithPath: override, isDirectory: true))
    }
    let support = fileManager.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support")
    candidates.append(support.appendingPathComponent("VoiceCommander/models/parakeet-tdt-0.6b-v3-coreml"))
    candidates.append(support.appendingPathComponent("FluidAudio/Models/parakeet-tdt-0.6b-v3-coreml"))
    return candidates.first { fileManager.fileExists(atPath: $0.appendingPathComponent("Encoder.mlmodelc").path) }
}

/// Decode the first audio track of any media file to 16 kHz mono Float32.
func readSamples(_ url: URL) async throws -> [Float] {
    let asset = AVURLAsset(url: url)
    guard let track = try await asset.loadTracks(withMediaType: .audio).first else {
        throw CLIError.noAudio(url.path)
    }
    let reader = try AVAssetReader(asset: asset)
    let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
        AVFormatIDKey: kAudioFormatLinearPCM,
        AVSampleRateKey: sampleRate,
        AVNumberOfChannelsKey: 1,
        AVLinearPCMBitDepthKey: 32,
        AVLinearPCMIsFloatKey: true,
        AVLinearPCMIsNonInterleaved: false,
        AVLinearPCMIsBigEndianKey: false,
    ])
    output.alwaysCopiesSampleData = false
    reader.add(output)
    guard reader.startReading() else { throw reader.error ?? CLIError.noAudio(url.path) }

    var samples: [Float] = []
    while let buffer = output.copyNextSampleBuffer() {
        guard let block = CMSampleBufferGetDataBuffer(buffer) else { continue }
        let length = CMBlockBufferGetDataLength(block)
        var chunk = [Float](repeating: 0, count: length / MemoryLayout<Float>.size)
        chunk.withUnsafeMutableBytes { raw in
            _ = CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: length, destination: raw.baseAddress!)
        }
        samples.append(contentsOf: chunk)
    }
    if reader.status == .failed { throw reader.error ?? CLIError.noAudio(url.path) }
    return samples
}

/// Parakeet emits SentencePiece pieces: "▁" marks the start of a new word.
func mergeWords(_ timings: [TokenTiming]) -> [Word] {
    var words: [Word] = []
    for timing in timings {
        let startsWord = timing.token.hasPrefix("▁") || timing.token.hasPrefix(" ")
        let piece = timing.token.replacingOccurrences(of: "▁", with: "").trimmingCharacters(in: .whitespaces)
        if piece.isEmpty { continue }
        let isPunctuation = piece.unicodeScalars.allSatisfy { CharacterSet.punctuationCharacters.contains($0) }
        if var last = words.last, !startsWord || isPunctuation {
            last.text += piece
            last.end = max(last.end, timing.endTime)
            last.confidence = min(last.confidence, timing.confidence)
            words[words.count - 1] = last
        } else {
            words.append(Word(text: piece, start: timing.startTime, end: timing.endTime, confidence: timing.confidence))
        }
    }
    return words
}

@main
enum StudioASRMain {
    static func main() async {
        // Core ML's runtime prints diagnostics to stdout (e.g. when several runs race on the compiled-model
        // cache), buffered and flushed at exit. Keep the real stdout for the JSON line alone and send
        // anything else written to it to stderr.
        let jsonOut = FileHandle(fileDescriptor: dup(STDOUT_FILENO), closeOnDealloc: true)
        dup2(STDERR_FILENO, STDOUT_FILENO)
        do {
            var arguments = Array(CommandLine.arguments.dropFirst())
            var modelDirectory: URL?
            if let index = arguments.firstIndex(of: "--model-dir") {
                guard index + 1 < arguments.count else { throw CLIError.usage("--model-dir needs a path") }
                modelDirectory = URL(fileURLWithPath: arguments[index + 1], isDirectory: true)
                arguments.removeSubrange(index...(index + 1))
            }
            guard arguments.count == 1 else { throw CLIError.usage("usage: studio-asr <media-file> [--model-dir DIR]") }
            guard let models = modelDirectory ?? defaultModelDirectory() else { throw CLIError.noModel }

            let media = URL(fileURLWithPath: arguments[0])
            let samples = try await readSamples(media)
            let manager = AsrManager(models: try await AsrModels.load(from: models, version: .v3))
            var state = TdtDecoderState.make(decoderLayers: await manager.decoderLayerCount)
            let result = try await manager.transcribe(samples, decoderState: &state)

            let output = Output(
                text: result.text.trimmingCharacters(in: .whitespacesAndNewlines),
                duration: Double(samples.count) / sampleRate,
                words: mergeWords(result.tokenTimings ?? [])
            )
            let encoder = JSONEncoder()
            encoder.outputFormatting = [.withoutEscapingSlashes]
            jsonOut.write(try encoder.encode(output) + Data("\n".utf8))
        } catch {
            FileHandle.standardError.write(Data("studio-asr: \(error.localizedDescription)\n".utf8))
            exit(1)
        }
    }
}
