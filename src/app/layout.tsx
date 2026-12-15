import type { Metadata } from "next";
import { Suspense } from "react";
import { Manrope } from "next/font/google";
import "./globals.css";

const manrope = Manrope({
  variable: "--font-sans",
  subsets: ["latin", "cyrillic"],
});

export const metadata: Metadata = {
  title: "Реестр ФЕРЗЛ",
  description: "Локальные массивы застрахованных и прикреплённых из ФЕРЗЛ",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ru" className={`${manrope.variable} h-full antialiased`}>
      <body className="min-h-full bg-background text-foreground">
        <Suspense fallback={<main className="px-4 py-16 text-sm text-muted-foreground">Открываем реестр…</main>}>
          {children}
        </Suspense>
      </body>
    </html>
  );
}
