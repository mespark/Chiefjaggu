import { APK_BASE64 } from "../../../lib/apkBase64";

// Serves the ChiefJaggu Android app (v1.0). The APK is stored in the repo as
// base64 text (lib/apkBase64.js) because the push flow only accepts UTF-8;
// it is decoded once here and sent as a normal APK download.
const apk = Buffer.from(APK_BASE64, "base64");

export function GET() {
  return new Response(apk, {
    headers: {
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Disposition": 'attachment; filename="ChiefJaggu.apk"',
      "Content-Length": String(apk.length),
      "Cache-Control": "public, max-age=86400",
    },
  });
}
