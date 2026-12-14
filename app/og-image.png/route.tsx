import { ImageResponse } from "next/og";

export const runtime = "edge";

export async function GET() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "1200px",
          height: "630px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px 64px",
          background: "linear-gradient(135deg, #0b1220 0%, #0f172a 55%, #172554 100%)",
          color: "#ffffff",
          fontFamily: "sans-serif",
          position: "relative",
        }}
      >
        {/* Top Row: Official CounterCub Logo + Free Forever Pill */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <div
              style={{
                width: "56px",
                height: "56px",
                borderRadius: "14px",
                background: "#2563eb",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <svg
                width="34"
                height="34"
                viewBox="0 0 512 512"
                fill="#ffffff"
                xmlns="http://www.w3.org/2000/svg"
              >
                <circle cx="180" cy="63" r="62" />
                <circle cx="332" cy="63" r="62" />
                <circle cx="75" cy="166" r="63" />
                <circle cx="437" cy="166" r="63" />
                <path d="M256 165C218 165 186 182 166 216L82 360C52 412 80 485 162 485H350C432 485 460 412 430 360L346 216C326 182 294 165 256 165Z" />
              </svg>
            </div>
            <div
              style={{
                display: "flex",
                fontSize: "34px",
                fontWeight: 800,
                letterSpacing: "-0.8px",
              }}
            >
              <span>Counter</span>
              <span style={{ color: "#60a5fa" }}>Cub</span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
              background: "rgba(16, 185, 129, 0.18)",
              border: "2px solid rgba(52, 211, 153, 0.55)",
              color: "#6ee7b7",
              borderRadius: "999px",
              padding: "10px 22px",
              fontSize: "20px",
              fontWeight: 700,
              letterSpacing: "0.4px",
            }}
          >
            FREE DASHBOARD FOREVER · ₹0/MO
          </div>
        </div>

        {/* Center Headline & Value Proposition */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "20px",
            maxWidth: "1000px",
          }}
        >
          <div
            style={{
              fontSize: "62px",
              fontWeight: 800,
              lineHeight: 1.1,
              letterSpacing: "-1.5px",
              color: "#ffffff",
            }}
          >
            Free POS &amp; B2B Billing Dashboard
          </div>
          <div
            style={{
              fontSize: "26px",
              lineHeight: 1.4,
              color: "#cbd5e1",
              fontWeight: 500,
            }}
          >
            Up to 5 active products free forever · GST Invoices, Inventory, WhatsApp Receipts, B2B Wholesale &amp; Mobile B2C Delivery
          </div>
        </div>

        {/* Bottom Feature Strip + Canonical URL */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderTop: "1px solid rgba(148, 163, 184, 0.25)",
            paddingTop: "24px",
          }}
        >
          <div style={{ display: "flex", gap: "14px" }}>
            {["Offline PWA POS", "B2B Dispatch", "GST & UPI", "No Credit Card"].map(
              (chip) => (
                <div
                  key={chip}
                  style={{
                    background: "rgba(37, 99, 235, 0.22)",
                    border: "1px solid rgba(96, 165, 250, 0.35)",
                    color: "#bfdbfe",
                    padding: "8px 16px",
                    borderRadius: "8px",
                    fontSize: "18px",
                    fontWeight: 600,
                  }}
                >
                  {chip}
                </div>
              )
            )}
          </div>
          <div
            style={{
              fontSize: "22px",
              fontWeight: 700,
              color: "#93c5fd",
            }}
          >
            www.countercub.com
          </div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: {
        "Cache-Control":
          "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800",
      },
    }
  );
}
