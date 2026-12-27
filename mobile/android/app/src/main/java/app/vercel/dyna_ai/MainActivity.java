package app.vercel.dyna_ai;

import android.os.Bundle;
import android.os.SystemClock;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

/** The live site of dYna AI in an app. */
public class MainActivity extends BridgeActivity {

    /** The Y stays until the page is drawn, but never longer than this. */
    private static final long LONGEST_OPENING_MS = 5000;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        SplashScreen opening = SplashScreen.installSplashScreen(this);
        registerPlugin(DynaAppPlugin.class);
        super.onCreate(savedInstanceState);
        DynaAppPlugin.paint(this, DynaAppPlugin.savedTheme(this));
        long start = SystemClock.uptimeMillis();
        opening.setKeepOnScreenCondition(
            () -> !DynaAppPlugin.pageReady && SystemClock.uptimeMillis() - start < LONGEST_OPENING_MS
        );
    }
}
