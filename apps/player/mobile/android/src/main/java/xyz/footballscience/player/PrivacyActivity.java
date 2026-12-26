package xyz.footballscience.player;

import android.app.*;
import android.os.Bundle;

public final class PrivacyActivity extends Activity {
    static final String PURPOSE = "Only connect your own phone. FS Player reads sleep from Oura via Health Connect to fill in Wellness. Sleep stages stay on this phone. Your Performance staff see duration and source only when you review and send your report. No advertising or resale. Disconnect under Profile or revoke Sleep in Health Connect. Previous reports remain with your team. Contact your club for access or deletion.";
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        new AlertDialog.Builder(this).setTitle("FS Player · Sleep privacy").setMessage(PURPOSE)
            .setPositiveButton("Close", (d, i) -> finish()).setOnCancelListener(d -> finish()).show();
    }
}
