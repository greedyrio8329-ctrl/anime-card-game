import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource/bebas-neue/latin-400.css";
import "@fontsource/oswald/latin-400.css";
import "@fontsource/oswald/latin-600.css";
import "@fontsource/oswald/latin-700.css";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "@fontsource/inter/latin-800.css";
import "@fontsource/teko/latin-400.css";
import "@fontsource/teko/latin-600.css";
import "@fontsource/teko/latin-700.css";
import { AppProvider } from "../components/AppProvider";
import AppShell from "../components/AppShell";
import "./globals.css";
import "./battle.css";

export const metadata: Metadata = {
  title: "Inkbound — Core Battle",
  description: "A deterministic anime trading card game with physical cards, canvas impacts, and local AI battles.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <AppProvider>
          <AppShell>{children}</AppShell>
        </AppProvider>
      </body>
    </html>
  );
}
