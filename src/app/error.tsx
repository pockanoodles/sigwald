"use client";

import { brand } from "@/lib/brand";
import { useEffect, useState } from "react";

import Link from "next/link";

import "../app/globals.css";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // Use client-side rendering to avoid hydration issues
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    // Set document title on the client side
    document.title = `Error | ${brand.name}`;
    // Log the error to an error reporting service
    console.error(error);
  }, [error]);

  // Only render the full content after mounting on the client
  if (!mounted) {
    return null;
  }

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="description" content="An error occurred" />
      </head>
      <body suppressHydrationWarning>
        <div className="flex min-h-screen flex-col items-center justify-center p-4 text-center">
          <h1 className="mb-4 text-4xl font-bold">Something went wrong!</h1>
          <p className="mb-6">An unexpected error has occurred.</p>
          <div className="flex space-x-4">
            <button
              onClick={reset}
              className="rounded bg-rust px-4 py-2 text-rust-foreground transition-colors hover:bg-rust-text"
            >
              Try again
            </button>
            <Link
              href="/"
              className="rounded bg-secondary px-4 py-2 text-secondary-foreground transition-colors hover:bg-hover"
            >
              Return Home
            </Link>
          </div>
        </div>
      </body>
    </html>
  );
}
