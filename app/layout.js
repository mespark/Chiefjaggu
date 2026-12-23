import { IBM_Plex_Sans, Bricolage_Grotesque, Instrument_Serif } from "next/font/google";
import "./globals.css";

const body = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--body" });
const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--display" });
const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--serif" });

export const viewport = { themeColor: "#04180F" };

const SITE = "https://chiefjaggu.mespark.in";
const TITLE = "ChiefJaggu — AI Photo Detector | Photo Asli Hai Ya AI? Free Online Check";
const DESC = "Free AI photo detector: check if a photo or video is AI-generated or real, and check WhatsApp screenshots and forwards before you share them. Photo asli hai ya AI, Chief bata dega. 100% private — files never leave your device. Hindi + English.";

export const metadata = {
  metadataBase: new URL(SITE),
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "ChiefJaggu", statusBarStyle: "black-translucent" },
  title: TITLE,
  description: DESC,
  keywords: ["AI photo detector", "AI image detector", "check if photo is AI", "AI generated photo check", "photo asli hai ya AI", "AI photo check online free", "deepfake photo detector", "AI video detector", "ChiefJaggu", "fake photo checker", "AI image checker Hindi", "WhatsApp forward checker", "screenshot checker", "fake news screenshot check", "forward karna chahiye ya nahi"],
  authors: [{ name: "Spark", url: "https://mespark.in" }],
  creator: "Spark",
  alternates: { canonical: SITE },
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large" } },
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
  openGraph: {
    type: "website", url: SITE, siteName: "ChiefJaggu", title: TITLE, description: DESC,
    locale: "en_IN", alternateLocale: ["hi_IN"],
  },
  twitter: { card: "summary_large_image", title: TITLE, description: DESC },
  category: "technology",
  verification: { google: "XNZqjMOKnoN0HAQArILzNeiGwNZSk_5c9ahSdgBceyk" },
};

const JSON_LD = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "ChiefJaggu",
  url: SITE,
  description: DESC,
  applicationCategory: "UtilitiesApplication",
  operatingSystem: "Any (web browser)",
  inLanguage: ["en", "hi"],
  offers: { "@type": "Offer", price: "0", priceCurrency: "INR" },
  author: { "@type": "Person", name: "Spark", url: "https://mespark.in", sameAs: ["https://instagram.com/mespark.py", "https://t.me/btwspark"] },
  featureList: ["AI-generated photo detection", "AI video check", "Screenshot and WhatsApp forward check with in-browser text reading", "Metadata and C2PA scan", "In-browser AI model", "Plain-language score guide", "Hindi and English", "Offline PWA", "Private, no uploads"],
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className={`${body.variable} ${display.variable} ${serif.variable}`}>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />
        {children}
      </body>
    </html>
  );
}
