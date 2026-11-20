import type { Metadata, Viewport } from "next";
import "./globals.css";
import { dreyName } from "@/lib/auth";
import { RegisterServiceWorker } from "@/components/RegisterServiceWorker";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: { default: dreyName(), template: `%s · ${dreyName()}` },
    description: "A drive for files, photos and videos kept in an S3 bucket you own.",
    manifest: "/manifest.webmanifest",
    icons: { icon: "/icon.svg", apple: "/icon-192.png" },
  };
}

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#A3441A" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <RegisterServiceWorker />
      </body>
    </html>
  );
}
