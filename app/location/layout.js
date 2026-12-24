const TITLE = "Photo Location Check — Where Was This Photo Taken? | ChiefJaggu";
const DESC =
  "Free photo location checker: drop a photo or video and see the GPS coordinates, Google Map location, device model, date and camera settings hidden inside the file. Read entirely in your browser — your file is never uploaded. English + Hindi.";

export const metadata = {
  title: TITLE,
  description: DESC,
  keywords: [
    "photo location check", "where was this photo taken", "photo GPS coordinates",
    "EXIF viewer online", "photo metadata viewer", "find photo location",
    "video location check", "photo se location pata karo", "ChiefJaggu",
  ],
  alternates: { canonical: "https://chiefjaggu.mespark.in/location" },
  openGraph: {
    type: "website", url: "https://chiefjaggu.mespark.in/location", siteName: "ChiefJaggu",
    title: TITLE, description: DESC, locale: "en_IN", alternateLocale: ["hi_IN"],
  },
  twitter: { card: "summary_large_image", title: TITLE, description: DESC },
};

export default function LocationLayout({ children }) {
  return children;
}
