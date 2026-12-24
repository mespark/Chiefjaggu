export default function sitemap() {
  return [
    {
      url: "https://chiefjaggu.mespark.in",
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: "https://chiefjaggu.mespark.in/location",
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.8,
    },
  ];
}
