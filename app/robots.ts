import { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL || "https://www.countercub.com";

  const disallowPaths = [
    "/site",
    "/api/",
    "/admin/",
    "/b2b/",
    "/b2c/",
    "/billing",
    "/invoices",
    "/daily-sales",
    "/sales",
    "/expenses",
    "/stock",
    "/inventory",
    "/notice-board",
    "/notifications",
    "/timesheet",
    "/mysalary",
    "/profile",
    "/contacts",
    "/calendar",
    "/debug",
    "/pending",
    "/super-admin/",
    "/login",
    "/reset-password",
    "/set-password",
    "/super-admin-login",
    "/tenant-not-found",
    "/email-preferences",
  ];

  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/"],
        disallow: disallowPaths,
      },
      {
        userAgent: [
          "Googlebot",
          "Bingbot",
          "Applebot",
          "OAI-SearchBot",
          "ChatGPT-User",
          "Claude-SearchBot",
          "PerplexityBot",
        ],
        allow: ["/"],
        disallow: disallowPaths,
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
