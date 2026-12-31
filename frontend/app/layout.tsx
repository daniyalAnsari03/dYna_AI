import type { Metadata, Viewport } from "next";
import { Inter, Tinos } from "next/font/google";
import PhoneBack from "@/components/shell/PhoneBack";
import { KEPT } from "@/oldBrowsers/keep";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
});

// The "Y" of the logo and its small "AI".
const tinos = Tinos({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-tinos",
});

/** The keyboard of a phone makes the page smaller, as in the Android app, so the input stands right above it. */
export const viewport: Viewport = { width: "device-width", initialScale: 1, interactiveWidget: "resizes-content" };

export const metadata: Metadata = {
  title: "dYna",
  description: "An AI workforce that does real work: research, documents, code and answers from your own database.",
};

// Runs while the document is parsed, before the first paint, so a stored
// light preference never flashes the dark theme. Dark is the default.
const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("taskforce-theme");if(t!=="light"&&t!=="dark")t="dark";document.documentElement.dataset.theme=t}catch(e){document.documentElement.dataset.theme="dark"}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${tinos.variable} antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: KEPT }} />
      </head>
      <body className="min-h-dvh">
        {children}
        <PhoneBack />
      </body>
    </html>
  );
}
