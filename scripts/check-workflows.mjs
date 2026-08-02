import { readdirSync, readFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { parseDocument } from "yaml";

const workflowsDir = resolve(".github", "workflows");
const workflowFiles = readdirSync(workflowsDir)
  .filter((file) => [".yml", ".yaml"].includes(extname(file)))
  .map((file) => join(workflowsDir, file));

let failed = false;

for (const file of workflowFiles) {
  const doc = parseDocument(readFileSync(file, "utf-8"));
  if (doc.errors.length > 0) {
    failed = true;
    console.error(`Invalid workflow YAML: ${file}`);
    for (const err of doc.errors) {
      console.error(`  ${err.message}`);
    }
  }
}

if (failed) {
  process.exit(1);
}

console.log(`Workflow YAML check passed: ${workflowFiles.length} files.`);
