import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt = "ChiefJaggu — Photo asli hai ya AI? Chief bata dega.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OgImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "linear-gradient(150deg,#0A3527,#04180F)", color: "#EAF5EC", fontFamily: "sans-serif", padding: 60 }}>
        <div style={{ fontSize: 110, display: "flex" }}>🐒</div>
        <div style={{ fontSize: 92, fontWeight: 800, display: "flex" }}>ChiefJaggu</div>
        <div style={{ fontSize: 44, color: "#D8FF7A", display: "flex", marginTop: 10 }}>Photo asli hai ya AI? Chief bata dega.</div>
        <div style={{ fontSize: 32, color: "#9DBFA8", display: "flex", marginTop: 26 }}>Free AI photo detector · 100% private · chiefjaggu.mespark.in</div>
      </div>
    ),
    size
  );
}
