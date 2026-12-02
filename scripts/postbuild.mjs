import fs from "node:fs";
import path from "node:path";

const esmDir = path.resolve("dist/esm");
const cjsDir = path.resolve("dist/cjs");

fs.mkdirSync(esmDir, { recursive: true });
fs.mkdirSync(cjsDir, { recursive: true });

fs.writeFileSync(path.join(esmDir, "package.json"), JSON.stringify({ type: "module" }, null, 2));
fs.writeFileSync(path.join(cjsDir, "package.json"), JSON.stringify({ type: "commonjs" }, null, 2));

for (const dir of [esmDir, cjsDir]) {
  const cliFile = path.join(dir, "cli.js");
  if (fs.existsSync(cliFile)) {
    const raw = fs.readFileSync(cliFile, "utf8");
    if (!raw.startsWith("#!/usr/bin/env node")) {
      fs.writeFileSync(cliFile, `#!/usr/bin/env node\n${raw}`, "utf8");
    }
    try {
      fs.chmodSync(cliFile, 0o755);
    } catch {
      // ignore chmod on Windows
    }
  }
}
