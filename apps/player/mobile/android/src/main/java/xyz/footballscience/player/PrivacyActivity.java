package xyz.footballscience.player;

import android.app.*;
import android.os.Bundle;

public final class PrivacyActivity extends Activity {
    static final String PURPOSE = "Only connect your own phone. FS Player reads sleep from Oura via Health Connect for your daily total. Sleep stages stay on this phone. Only after separate consent, your Performance staff can see the duration and source even without Wellness. No advertising or resale. Disconnect under Profile or revoke Sleep in Health Connect. Stopping sharing hides synced totals from staff. Previous Wellness reports remain. Contact your club for access or deletion.";
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        new AlertDialog.Builder(this).setTitle("FS Player · Sleep privacy").setMessage(PURPOSE)
            .setPositiveButton("Close", (d, i) -> finish()).setOnCancelListener(d -> finish()).show();
    }
}
