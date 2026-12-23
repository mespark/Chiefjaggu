import { IBM_Plex_Sans, Bricolage_Grotesque, Instrument_Serif } from "next/font/google";
import "./globals.css";

const body = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--body" });
const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--display" });
const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--serif" });

export const viewport = { themeColor: "#04180F" };

export const metadata = {
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "ChiefJaggu", statusBarStyle: "black-translucent" },
  title: "ChiefJaggu: was this photo or video made by AI?",
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
  openGraph: { title: "ChiefJaggu", description: "Photo asli hai ya AI? Chief bata dega.", images: ["/icon.svg"] },
  description: "Upload a photo or video. ChiefJaggu reads its hidden data and pixels and explains in plain words whether it looks AI-generated. Files stay on your device.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className={`${body.variable} ${display.variable} ${serif.variable}`}>{children}</body>
    </html>
  );
}
