import AppKit
import WebKit

@main @MainActor
final class VoiceApplication: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate {
    private let home = URL(string: "https://footballscience.xyz/")!
    private let voice = VoiceBridge()
    private let handlerName = "footballScienceVoice"
    private var window: NSWindow!
    private var browser: WKWebView!

    static func main() {
        let app = NSApplication.shared
        let delegate = VoiceApplication()
        app.setActivationPolicy(.regular)
        app.delegate = delegate
        withExtendedLifetime(delegate) { app.run() }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        installMenu()
        let configuration = WKWebViewConfiguration()
        configuration.limitsNavigationsToAppBoundDomains = true
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        configuration.userContentController.addScriptMessageHandler(voice, contentWorld: .page, name: handlerName)
        browser = WKWebView(frame: .zero, configuration: configuration)
        browser.navigationDelegate = self
        browser.uiDelegate = self
        browser.allowsBackForwardNavigationGestures = true

        let screen = NSScreen.main?.visibleFrame.size ?? NSSize(width: 1280, height: 840)
        let size = NSSize(width: min(1360, screen.width * 0.95), height: min(900, screen.height * 0.9))
        window = NSWindow(contentRect: NSRect(origin: .zero, size: size),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable],
                          backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.delegate = self
        window.title = "Football Science"
        window.contentMinSize = NSSize(width: 640, height: 440)
        window.contentView = browser
        window.center()
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(browser)
        NSApp.activate(ignoringOtherApps: true)
        browser.load(URLRequest(url: home))
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func windowWillClose(_ notification: Notification) {
        browser.configuration.userContentController.removeScriptMessageHandler(forName: handlerName, contentWorld: .page)
        browser.stopLoading()
        voice.reset()
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        voice.shutdown { sender.reply(toApplicationShouldTerminate: true) }
        return .terminateLater
    }

    private func trusted(_ url: URL?) -> Bool {
        guard let url else { return false }
        return url.scheme == "https" && url.host == home.host && (url.port == nil || url.port == 443)
            && url.user == nil && url.password == nil
    }

    private func trusted(_ origin: WKSecurityOrigin) -> Bool {
        origin.protocol == "https" && origin.host == home.host && (origin.port == 0 || origin.port == 443)
    }

    // Check the destination again after redirects. New windows and subframes
    // cannot open a second document with access to the native handler.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let allowed = action.targetFrame?.isMainFrame == true && action.sourceFrame.isMainFrame
            && trusted(action.request.url)
        decisionHandler(allowed ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        decisionHandler(response.isForMainFrame && trusted(response.response.url) && response.canShowMIMEType
                        ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        voice.reset()
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        voice.reset()
        offerReload()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
                 withError error: Error) {
        guard (error as NSError).code != NSURLErrorCancelled, webView.url == nil else { return }
        offerReload()
    }

    private func offerReload() {
        guard window.isVisible, window.attachedSheet == nil else { return }
        let alert = NSAlert()
        alert.messageText = "Football Science could not load."
        alert.addButton(withTitle: "Reload")
        alert.addButton(withTitle: "Cancel")
        alert.beginSheetModal(for: window) { [weak self] result in
            if result == .alertFirstButtonReturn { self?.reload() }
        }
    }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        let allowed = type == .microphone && frame.isMainFrame && trusted(origin)
            && trusted(frame.securityOrigin) && trusted(webView.url)
        decisionHandler(allowed ? .prompt : .deny)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard frame.isMainFrame, trusted(frame.securityOrigin), trusted(webView.url),
              window.isVisible, window.attachedSheet == nil else { completionHandler(false); return }
        let alert = NSAlert()
        alert.messageText = "Football Science"
        alert.informativeText = String(message.prefix(1000))
        alert.addButton(withTitle: "OK")
        alert.addButton(withTitle: "Cancel")
        alert.beginSheetModal(for: window) { result in completionHandler(result == .alertFirstButtonReturn) }
    }

    @objc private func goBack() { browser.goBack() }
    @objc private func goForward() { browser.goForward() }
    @objc private func reload() {
        if trusted(browser.url) { browser.reload() }
        else { browser.load(URLRequest(url: home)) }
    }

    private func installMenu() {
        let bar = NSMenu()
        func menu(_ title: String) -> NSMenu {
            let item = NSMenuItem()
            let submenu = NSMenu(title: title)
            bar.addItem(item)
            item.submenu = submenu
            return submenu
        }
        let app = menu("Football Science")
        app.addItem(withTitle: "Hide Football Science", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(.separator())
        app.addItem(withTitle: "Quit Football Science", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")

        let page = menu("Page")
        page.addItem(withTitle: "Back", action: #selector(goBack), keyEquivalent: "[").target = self
        page.addItem(withTitle: "Forward", action: #selector(goForward), keyEquivalent: "]").target = self
        page.addItem(withTitle: "Reload", action: #selector(reload), keyEquivalent: "r").target = self
        page.addItem(.separator())
        page.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")

        let edit = menu("Edit")
        edit.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        edit.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
        edit.addItem(.separator())
        edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        NSApp.mainMenu = bar
    }
}
