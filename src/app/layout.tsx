import type { Metadata } from "next";
import { Home as HomeIcon, Trophy, Users, User as UserIcon } from "lucide-react";
import Link from "next/link";
import "./globals.css";

export const viewport = {
  themeColor: "#C6FF00",
};

export const metadata: Metadata = {
  title: "What's the Score? | WTS",
  description: "Track your squash match results with ease.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "WTS",
  },
  icons: {
    // Ikona karty przeglądarki: src/app/favicon.ico (16–256 px, link dodaje Next.js) i PNG dla ekranów o wysokiej
    // rozdzielczości.
    icon: [
      { url: "/icons/squash-ball-96x96.png", sizes: "96x96", type: "image/png" },
      { url: "/icons/squash-ball-192x192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [
      { url: "/icons/squash-ball-152x152.png", sizes: "152x152", type: "image/png" },
      { url: "/icons/squash-ball-192x192.png", sizes: "192x192", type: "image/png" },
    ],
  },
};

import Navbar from "@/components/layout/Navbar";
import { LanguageProvider } from "@/lib/i18n/LanguageContext";
import { PwaPrompt } from "@/components/ui/PwaPrompt";
import { SessionProvider } from "@/lib/auth/SessionContext";
import { getSessionUser } from "@/lib/auth/session";
import { PWA_EARLY_SCRIPT } from "@/lib/pwa/early-script";

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await getSessionUser();

  return (
    <html lang="pl">
      <head>
        {/* Przechwytuje beforeinstallprompt/appinstalled przed załadowaniem Reacta (src/lib/pwa/early-script.ts). */}
        <script dangerouslySetInnerHTML={{ __html: PWA_EARLY_SCRIPT }} />
      </head>
      <body className="antialiased min-h-screen pb-20">
        <SessionProvider initialUser={user}>
        <LanguageProvider>
          <main className="max-w-md mx-auto px-4 pt-6">
            {children}
          </main>
          
          <PwaPrompt />
          <Navbar />
        </LanguageProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
