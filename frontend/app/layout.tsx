import type { Metadata } from "next";
import { Inter, Tinos } from "next/font/google";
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
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
