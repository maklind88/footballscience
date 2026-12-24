import Foundation
import WebKit

// The page owns the microphone and all user decisions. This bridge can only
// turn bounded mono samples into text. It cannot fetch URLs or open user files.
private final class SpeechModel: @unchecked Sendable {
    let handle: OpaquePointer
    init?() {
        guard let root = Bundle.main.resourcePath, let native = fs_load(root) else { return nil }
        handle = native
    }
    deinit { fs_release(handle) }

    func recognize(_ audio: String, _ cuts: [Int32], _ preview: Bool, _ job: Int32) -> String? {
        guard let bytes = Data(base64Encoded: audio), bytes.count.isMultiple(of: 2),
              bytes.count <= 32000 * (preview ? 10 : 121) else { return nil }
        defer { fs_forget_text(handle) }
        return bytes.withUnsafeBytes { pcm in
            cuts.withUnsafeBufferPointer { bounds in
                guard let text = fs_recognize(handle, job, pcm.baseAddress, Int32(bytes.count / 2),
                                              bounds.baseAddress, Int32(cuts.count), preview) else { return nil }
                return String(validatingUTF8: text)
            }
        }
    }
}

@MainActor
final class VoiceBridge: NSObject, WKScriptMessageHandlerWithReply {
    private let queue = DispatchQueue(label: "xyz.footballscience.speech", qos: .userInitiated)
    private var session: UUID?
    private var model: SpeechModel?
    private var running: Int32?
    private var counter: Int32 = 0
    private var terminating = false

    override init() {
        super.init()
        // Preparing the device must not block WebKit or request microphone access.
        queue.async { fs_prepare_device() }
    }

    func reset() {
        if let running, let model { fs_cancel(model.handle, running) }
        session = nil
        model = nil
        running = nil
    }

    // Metal resources must outlive their last command, including when
    // the user quits during model loading or immediately after Stop.
    func shutdown(completion: @escaping @MainActor () -> Void) {
        terminating = true
        reset()
        queue.async { DispatchQueue.main.async { completion() } }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler reply: @escaping (Any?, String?) -> Void) {
        let origin = message.frameInfo.securityOrigin
        guard !terminating, message.name == "footballScienceVoice", message.frameInfo.isMainFrame,
              origin.protocol == "https", origin.host == "footballscience.xyz",
              origin.port == 0 || origin.port == 443,
              let body = message.body as? [String: Any], body["version"] as? Int == 1,
              let id = (body["session"] as? String).flatMap(UUID.init(uuidString:)),
              let action = body["action"] as? String else {
            reply(nil, "Unavailable"); return
        }
        if action == "open" {
            guard session == nil else { reply(nil, "Busy"); return }
            session = id
            counter = 0
            queue.async {
                let engine = SpeechModel()
                DispatchQueue.main.async {
                    guard self.session == id, let engine else {
                        if self.session == id { self.reset() }
                        reply(nil, "Unavailable"); return
                    }
                    self.model = engine
                    reply(["version": 1, "ready": true], nil)
                }
            }
            return
        }
        guard session == id else { reply(nil, "Expired"); return }
        if action == "close" { reset(); reply(true, nil); return }
        guard let model else { reply(nil, "Unavailable"); return }
        if action == "cancel" {
            // A timed-out preview may still be draining. The serial queue
            // protects the model while Stop enqueues the accurate pass.
            if let job = running {
                fs_cancel(model.handle, job)
                running = nil
            }
            reply(true, nil)
            return
        }
        guard action == "run", running == nil, let preview = body["preview"] as? Bool,
              let pcm = body["pcm"] as? String, !pcm.isEmpty, pcm.utf8.count <= (preview ? 426668 : 5162668),
              let cuts = body["cuts"] as? [Int32], cuts.count <= 13 else {
            reply(nil, "Invalid recording"); return
        }

        guard counter < Int32.max else { reply(nil, "Expired"); return }
        counter += 1
        let job = counter
        running = job
        queue.async {
            let output = model.recognize(pcm, cuts, preview, job)
            DispatchQueue.main.async {
                guard self.session == id, self.running == job else { reply(nil, "Expired"); return }
                self.running = nil
                guard let output else { reply(nil, "Interrupted"); return }
                reply(["text": output], nil)
            }
        }
    }
}
