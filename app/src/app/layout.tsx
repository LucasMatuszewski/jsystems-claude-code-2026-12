import type { Metadata } from "next";
import { Geist_Mono, Poppins } from "next/font/google";
import { AppHeader } from "@/components/layout/app-header";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const poppins = Poppins({
  weight: ["400", "500", "600", "700", "800"],
  subsets: ["latin", "latin-ext"],
  variable: "--font-poppins",
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Copilot decyzji serwisowych",
  description: "Wsparcie decyzji w sprawach reklamacji i zwrotów sprzętu",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pl" className={`${poppins.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-surface-light">
        <div className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-6 py-5">
          <AppHeader />
          <main className="flex flex-1 flex-col">{children}</main>
        </div>
        <Toaster />
      </body>
    </html>
  );
}
