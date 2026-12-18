import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { DesignMaxFixture } from "./FixtureClient";

export const metadata: Metadata = {
  title: "Design MAX Synthetic Fixture",
  description: "Development-only responsive and accessible UI fixture",
};

export default function DesignMaxFixturePage() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  return <DesignMaxFixture />;
}
