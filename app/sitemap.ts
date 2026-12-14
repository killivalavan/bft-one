import { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL || "https://www.countercub.com";
  const lastModified = new Date("2026-12-14T00:00:00.000Z");

  return [
    {
      url: baseUrl,
      lastModified,
    },
  ];
}
