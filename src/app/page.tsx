import { connection } from "next/server";
import { generationAllowed } from "../server/fatoora/config";
import Dashboard from "./fatoora/Dashboard";

export const metadata = {
  title: "Invoice dashboard | Fatoora Sandbox",
  description: "Inspect synthetic Saudi B2B invoices, clearance results and invoice chain integrity.",
};

export default async function Page() {
  await connection();
  return <Dashboard generationEnabled={generationAllowed(process.env)} />;
}
