import type { Metadata, Viewport } from "next";
import "@fontsource-variable/roboto";
import "./globals.css";
export const metadata: Metadata = {
  title: "ATS · Tuyển dụng",
  description: "Không gian tuyển dụng ATS V2",
  // Ask Dark Reader-style extensions not to recolor the app.
  other: { "darkreader-lock": "true" },
};
// ATS is designed for a light theme only: stop browsers' automatic dark mode
// (e.g. Chrome "Auto Dark Mode for Web Contents") from inverting the pages.
export const viewport: Viewport = { colorScheme: "only light" };
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
