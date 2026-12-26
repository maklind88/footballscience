package xyz.footballscience.player;

import android.app.*;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.health.connect.HealthConnectManager;
import android.net.Uri;
import android.os.Bundle;
import android.view.*;
import android.webkit.*;
import androidx.webkit.*;
import java.time.*;
import java.util.Set;
import org.json.*;

public final class PlayerActivity extends Activity {
    private static final String ORIGIN = "https://player.footballscience.xyz";
    private static final String UUID = "[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}";
    private WebView player;
    private SharedPreferences prefs;
    private HealthConnectManager health;
    private long generation;
    private boolean foreground;
    private Request pending;

    private record Request(long ticket, String token, String id, JavaScriptReplyProxy port) {
        void reply(String status, int minutes) {
            try {
                var result = new JSONObject().put("id", id).put("status", status);
                if (minutes > 0) result.put("minutes", minutes);
                port.postMessage(result.toString());
            } catch (JSONException | IllegalStateException ignored) { /* Page closed. */ }
        }
    }

    private static boolean trusted(Uri uri) {
        return "https".equals(uri.getScheme()) && "player.footballscience.xyz".equals(uri.getHost())
            && uri.getUserInfo() == null && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        prefs = getSharedPreferences("connections", MODE_PRIVATE);
        health = getSystemService(HealthConnectManager.class);
        player = new WebView(this);
        player.setOnApplyWindowInsetsListener((v, insets) -> {
            var safe = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(safe.left, safe.top, safe.right, safe.bottom);
            return insets;
        });
        setContentView(player);
        WebSettings settings = player.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptThirdPartyCookies(player, false);
        player.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                return !req.isForMainFrame() || !trusted(req.getUrl());
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) { generation++; }
            @Override public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError error) {
                if (req.isForMainFrame() && !isFinishing())
                    new AlertDialog.Builder(PlayerActivity.this).setTitle("Couldn’t open FS Player")
                        .setPositiveButton("Retry", (d, i) -> view.loadUrl(ORIGIN + "/"))
                        .setNegativeButton("Close", (d, i) -> finish()).show();
            }
        });
        if (health != null && WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(player, "fsOura", Set.of(ORIGIN), (view, message, origin, main, port) -> {
                if (!main || !trusted(origin) || message.getType() != WebMessageCompat.TYPE_STRING) return;
                String data = message.getData();
                if (data == null || data.length() > 240) return;
                try { handle(new JSONObject(data), port); } catch (JSONException ignored) { }
            });
        }
        player.loadUrl(ORIGIN + "/");
    }

    private boolean permitted() { return checkSelfPermission(HealthReader.READ) == PackageManager.PERMISSION_GRANTED; }
    private boolean linked(Request req) { return req.token.equals(prefs.getString("link", null)); }
    private boolean current(Request req) {
        return generation == req.ticket && !isFinishing() && !isDestroyed() && player.getUrl() != null
            && trusted(Uri.parse(player.getUrl()));
    }

    private void handle(JSONObject data, JavaScriptReplyProxy port) throws JSONException {
        var req = new Request(generation, data.getString("token"), data.getString("id"), port);
        if (!req.id.matches(UUID) || !req.token.matches(UUID) || !current(req)) return;
        String action = data.getString("action");
        if ("disconnect".equals(action)) {
            generation++;
            if (linked(req)) prefs.edit().remove("link").apply();
            req.reply("off", 0);
        } else if (foreground && "connect".equals(action) && pending == null) {
            pending = req;
            new AlertDialog.Builder(this).setTitle("Use Oura via Health Connect?").setMessage(PrivacyActivity.PURPOSE)
                .setPositiveButton("Continue", (d, i) -> {
                    if (!current(req) || !foreground) finishPermission(false);
                    else if (permitted()) finishPermission(true);
                    else requestPermissions(new String[]{HealthReader.READ}, 12);
                }).setNegativeButton("Cancel", (d, i) -> finishPermission(false))
                .setOnCancelListener(d -> finishPermission(false)).show();
        } else if (foreground && "read".equals(action) && linked(req) && permitted()) {
            String day = data.getString("day");
            try {
                var night = new Night(day, ZonedDateTime.now());
                HealthReader.read(health, night, getMainExecutor(), minutes -> {
                    if (minutes > 0 && foreground && current(req) && linked(req) && permitted()
                        && LocalDate.now().toString().equals(day)) req.reply("ok", minutes);
                    else req.reply("empty", 0);
                });
            } catch (IllegalArgumentException e) { req.reply("date", 0); }
              catch (RuntimeException e) { req.reply("empty", 0); }
        } else req.reply(foreground ? "off" : "empty", 0);
    }

    private void finishPermission(boolean granted) {
        Request req = pending;
        pending = null;
        if (req == null) return;
        if (granted && current(req)) {
            prefs.edit().putString("link", req.token).apply();
            req.reply("connected", 0);
        } else req.reply("off", 0);
    }
    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == 12) finishPermission(permitted());
    }
    @Override protected void onResume() { super.onResume(); foreground = true; player.onResume(); }
    @Override protected void onPause() { foreground = false; player.onPause(); super.onPause(); }
    @Override protected void onDestroy() {
        generation++;
        if (player.getParent() instanceof ViewGroup group) group.removeView(player);
        player.destroy();
        super.onDestroy();
    }
}
