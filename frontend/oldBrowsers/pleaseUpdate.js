/* eslint-disable @typescript-eslint/no-unused-vars -- an old browser wants the name behind catch */
/* For browsers of any age: no new words of the language, no new CSS. It comes in the place of every script of the page. */
(function (w, d) {
  if (w.dynaOld) return;
  w.dynaOld = true;
  // the phone was updated, but this file is still kept: bring the right ones and open the page again
  if (typeof w.WeakRef !== "undefined" && w.fetch) {
    var all = d.getElementsByTagName("script"), left = 1, i;
    var done = function () {
      left -= 1;
      if (left > 0) return;
      try {
        if (w.sessionStorage.getItem("dyna-fresh")) return;
        w.sessionStorage.setItem("dyna-fresh", "1");
      } catch (e) { return; }
      w.location.reload();
    };
    for (i = 0; i < all.length; i += 1) if (/\/_next\/static\//.test(all[i].src)) {
      left += 1;
      w.fetch(all[i].src, { cache: "reload" }).then(done, done);
    }
    done();
    return;
  }
  var android = /Android/i.test(w.navigator.userAgent), app = /; wv\)/.test(w.navigator.userAgent) || !!w.Capacitor;
  var phone = (/Android (\d+)[\d.]*/.exec(w.navigator.userAgent) || []), browser = (/Chrome\/([\d.]+)/.exec(w.navigator.userAgent) || [])[1] || "?";
  // Android 7, 8 and 9 show the pages of an app with Chrome, all others with the System WebView
  var chrome = !app || (phone[1] >= 7 && phone[1] <= 9);
  var part = chrome ? "Google Chrome" : "Android System WebView";
  var link = "https://play.google.com/store/apps/details?id=" + (chrome ? "com.android.chrome" : "com.google.android.webview");
  var light = false;
  try { light = w.localStorage.getItem("taskforce-theme") === "light"; } catch (e) { /* dark then */ }
  var ink = light ? "#191919" : "#f0efec", soft = light ? "#5f5e5a" : "#a3a29d", page = light ? "#ffffff" : "#0b0b0b";
  var line = function (text, style) { return '<p style="margin:0 0 10px;' + (style || "") + '">' + text + "</p>"; };
  var show = function () {
    var box = d.createElement("div");
    box.setAttribute("role", "alert");
    box.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;z-index:2147483647;overflow:auto;-webkit-overflow-scrolling:touch;background:" + page + ";color:" + ink + ";font:16px/1.5 sans-serif;text-align:center";
    box.innerHTML = '<div style="max-width:420px;margin:0 auto;padding:72px 24px 40px">' +
      line("Please update your phone", "font-size:22px;font-weight:bold") +
      line("dYna needs a newer " + part + ". Update it, then open dYna again.") +
      line(part + " purana hai. Isay update karen, phir dYna dobara kholen.", "color:" + soft) +
      (android ? '<p style="margin:26px 0"><a href="' + link + '" style="display:inline-block;padding:13px 34px;border-radius:25px;background:' + ink + ";color:" + page + ';font-weight:bold;text-decoration:none">Update</a></p>' : "") +
      (app ? line("No button? Open Play Store, write \"" + part + "\" and press Update.", "font-size:14px;color:" + soft) +
        line("Button na chale to Play Store kholen, \"" + part + "\" likhen aur Update dabayen.", "font-size:14px;color:" + soft) : "") +
      line((phone[0] ? phone[0] + ", " : "") + "browser " + browser, "margin-top:26px;font-size:13px;color:" + soft) + "</div>";
    d.body.appendChild(box);
  };
  if (d.body && d.readyState !== "loading") show();
  else d.addEventListener("DOMContentLoaded", show);
})(window, document);
