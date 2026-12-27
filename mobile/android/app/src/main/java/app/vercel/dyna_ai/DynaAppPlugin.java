package app.vercel.dyna_ai;

import android.app.Activity;
import android.content.Context;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.view.Window;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** The page tells the app whether Appearance is dark or light. */
@CapacitorPlugin(name = "DynaApp")
public class DynaAppPlugin extends Plugin {

    private static final String STORE = "dyna";
    private static final String THEME = "theme";
    private static final String LIGHT = "light";

    /** true once the first page has spoken */
    static volatile boolean pageReady = false;

    @PluginMethod
    public void theme(PluginCall call) {
        boolean light = LIGHT.equals(call.getString(THEME));
        Activity activity = getActivity();
        activity.getSharedPreferences(STORE, Context.MODE_PRIVATE).edit().putString(THEME, light ? LIGHT : "dark").apply();
        activity.runOnUiThread(() -> {
            paint(activity, light);
            pageReady = true;
            call.resolve();
        });
    }

    static boolean savedTheme(Context context) {
        return LIGHT.equals(context.getSharedPreferences(STORE, Context.MODE_PRIVATE).getString(THEME, "dark"));
    }

    /** Colours the edges of the phone around the page, and the next opening. */
    @SuppressWarnings("deprecation")
    static void paint(Activity activity, boolean light) {
        Window window = activity.getWindow();
        int color = ContextCompat.getColor(activity, light ? R.color.app_light : R.color.app_dark);
        window.setBackgroundDrawable(new ColorDrawable(color));
        // Android 15 draws the page colour itself; older ones need it said
        window.setStatusBarColor(color);
        // before Android 8 the buttons cannot be dark, so their bar stays dark
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O || !light) window.setNavigationBarColor(color);
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, window.getDecorView());
        bars.setAppearanceLightStatusBars(light);
        bars.setAppearanceLightNavigationBars(light);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            activity.getSplashScreen().setSplashScreenTheme(light ? R.style.AppTheme_LaunchLight : R.style.AppTheme_NoActionBarLaunch);
        }
    }
}
