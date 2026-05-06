import "./globals.css";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Qwen Smart Inventory",
  description: "Personal home inventory powered by Qwen and Supabase.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <header className="site-header">
          <div className="site-header-inner">
            <Link href="/" className="site-title">
              Smart Inventory
            </Link>
            <nav className="site-nav">
              <Link href="/" className="site-nav-link">
                家庭物品
              </Link>
              <Link href="/wardrobe" className="site-nav-link">
                衣柜
              </Link>
            </nav>
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
