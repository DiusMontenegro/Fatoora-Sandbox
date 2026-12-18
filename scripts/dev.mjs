import nextEnv from "@next/env";

// Load the same local env files Next uses before choosing its listening port.
nextEnv.loadEnvConfig(process.cwd(), true);
process.env.PORT ||= "10000";
process.argv = [process.argv[0], "next", "dev", ...process.argv.slice(2)];
await import("next/dist/bin/next");
