import type { Metadata } from "next";
import { AppShell } from "@/components/shell/AppShell";

// Private pages: a clear title and kept out of search engines.
export const metadata: Metadata = { title: "Compare interviews", robots: { index: false, follow: false } };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
