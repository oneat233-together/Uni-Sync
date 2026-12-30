import type { Metadata } from "next";
import "./globals.css";
import { ToastProvider } from "@/components/toast-provider";
import { Assistant } from "@/components/assistant";

export const metadata: Metadata = {
  title: "UniSync — Campus Operations",
  description: "A unified campus platform for projects, treasury, alerts, and commutes.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <ToastProvider>
          {children}
          <Assistant />
        </ToastProvider>
      </body>
    </html>
  );
}
