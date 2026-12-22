import { runCli } from "./runner.js";

const exitCode = await runCli({
  argv: process.argv.slice(2),
});

process.exitCode = exitCode;
