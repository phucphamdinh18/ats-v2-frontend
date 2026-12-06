import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
// Inter (same family as firegroup.io), self-hosted at build time, with the
// Vietnamese subset so diacritics render in the same face as Latin text.
const inter = Inter({
  subsets: ["latin", "latin-ext", "vietnamese"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
  variable: "--font-inter",
});
export const metadata: Metadata = {
  title: "ATS · Tuyển dụng",
  description: "Không gian tuyển dụng ATS V2",
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi" className={inter.variable}>
      <body>{children}</body>
    </html>
  );
}
