import type { Metadata, Viewport } from "next";
import "./globals.css";
import { dreyName } from "@/lib/auth";
import { RegisterServiceWorker } from "@/components/RegisterServiceWorker";
import { KitProvider } from "@/components/ui/KitProvider";
import { THEME_COLORS, themeBootScript } from "@/client/theme";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: { default: dreyName(), template: `%s · ${dreyName()}` },
    description: "A drive for files, photos and videos kept in Amazon S3 storage you own.",
    manifest: "/manifest.webmanifest",
    icons: {
      icon: [
        { url: "/favicon.svg", type: "image/svg+xml" },
        { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
        { url: "/favicon-16.png", sizes: "16x16", type: "image/png" },
      ],
      apple: { url: "/apple-touch-icon.png", sizes: "180x180" },
    },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLORS.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLORS.dark },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      </head>
      <body>
        <KitProvider>{children}</KitProvider>
        <RegisterServiceWorker />
      </body>
    </html>
  );
}
