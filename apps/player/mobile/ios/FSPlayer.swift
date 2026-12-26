import HealthKit
import SwiftUI
import WebKit

@main
struct FSPlayer: App {
    @Environment(\.scenePhase) private var phase
    var body: some Scene {
        WindowGroup {
            PlayerView().overlay {
                if phase != .active { Color(uiColor: .systemBackground).ignoresSafeArea() }
            }
        }
    }
}

struct PlayerView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> PlayerController { PlayerController() }
    func updateUIViewController(_ controller: PlayerController, context: Context) {}
    static func dismantleUIViewController(_ controller: PlayerController, coordinator: ()) {
        controller.page.configuration.userContentController.removeScriptMessageHandler(forName: "fsOura", contentWorld: .page)
    }
}

final class PlayerController: UIViewController, WKNavigationDelegate, WKScriptMessageHandlerWithReply {
    private let origin = URL(string: "https://player.footballscience.xyz/")!
    private let reader = HealthReader()
    private let key = "fs.oura.enabled"
    private var generation = 0
    private var linked: String? {
        get { UserDefaults.standard.string(forKey: key) }
        set { UserDefaults.standard.set(newValue, forKey: key) }
    }
    private(set) var page: WKWebView!

    override func loadView() {
        let config = WKWebViewConfiguration()
        if HKHealthStore.isHealthDataAvailable() {
            config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "fsOura")
        }
        page = WKWebView(frame: .zero, configuration: config)
        page.navigationDelegate = self
        view = page
        page.load(URLRequest(url: origin))
    }

    private func trusted(_ url: URL?) -> Bool {
        url?.scheme == "https" && url?.host == origin.host && (url?.port ?? 443) == 443
            && url?.user == nil && url?.password == nil
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.targetFrame?.isMainFrame == true && trusted(action.request.url) ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        generation += 1
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        guard (error as NSError).code != NSURLErrorCancelled else { return }
        let alert = UIAlertController(title: "Couldn’t open FS Player", message: "Check your connection.", preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Retry", style: .default) { _ in webView.load(URLRequest(url: self.origin)) })
        present(alert, animated: true)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        let from = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame, message.webView === page, trusted(page.url),
              from.protocol == "https", from.host == origin.host, [0,443].contains(from.port),
              let request = message.body as? [String:String], let id = request["id"], let token = request["token"],
              UUID(uuidString: id) != nil, UUID(uuidString: token) != nil else { replyHandler(nil, "Unavailable"); return }
        func reply(_ status: String, _ minutes: Int? = nil) {
            var response: [String:Any] = ["id": id, "status": status]
            if let value = minutes { response["minutes"] = value }
            replyHandler(response, nil)
        }
        if request["action"] == "disconnect" {
            generation += 1
            if linked == token { linked = nil }
            reply("off")
            return
        }
        let ticket = generation
        guard UIApplication.shared.applicationState == .active else { reply("empty"); return }
        if request["action"] == "connect", presentedViewController == nil {
            let prompt = UIAlertController(title: "Use Oura via Apple Health?",
                message: "Only connect your own phone. Allow access to your Oura sleep on this phone. Sharing your daily duration and source with Performance staff requires a separate choice in FS Player. You can stop sharing in Profile.",
                preferredStyle: .alert)
            prompt.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in reply("off") })
            prompt.addAction(UIAlertAction(title: "Continue", style: .default) { _ in
                guard self.generation == ticket else { reply("off"); return }
                self.reader.authorize { ok in
                    guard ok, self.generation == ticket else { reply("off"); return }
                    self.linked = token
                    reply("connected")
                }
            })
            present(prompt, animated: true)
            return
        }
        guard request["action"] == "read", linked == token else { reply("off"); return }
        let day = request["day"] ?? ""
        guard let night = Night(day: day) else { reply("date"); return }
        reader.read(night) { value in
            guard self.generation == ticket, self.linked == token, self.trusted(self.page.url),
                  UIApplication.shared.applicationState == .active, Night(day: day) != nil,
                  let minutes = value else { reply("empty"); return }
            reply("ok", minutes)
        }
    }
}
