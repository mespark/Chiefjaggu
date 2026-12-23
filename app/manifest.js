export default function manifest() {
  return {
    name: "ChiefJaggu — AI photo & video detector",
    short_name: "ChiefJaggu",
    description:
      "Photo asli hai ya AI? Chief bata dega. Checks photos and videos for signs of AI generation, entirely in your browser.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#04180F",
    theme_color: "#04180F",
    lang: "en",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
    ],
  };
}
