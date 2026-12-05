import { registerHooks } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const srcRoot = path.resolve(process.cwd(), "src");

registerHooks({
  resolve(specifier, context, nextResolve) {
    let targetPath = null;
    if (specifier.startsWith("@/")) {
      targetPath = path.join(srcRoot, specifier.slice(2));
    } else if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith("file:")
    ) {
      const parentDir = path.dirname(new URL(context.parentURL).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
      const candidate = path.resolve(parentDir, specifier);
      if (!fs.existsSync(candidate) && fs.existsSync(candidate + ".ts")) {
        targetPath = candidate + ".ts";
      }
    }
    if (targetPath) {
      if (!fs.existsSync(targetPath) && fs.existsSync(targetPath + ".ts")) {
        targetPath += ".ts";
      } else if (fs.existsSync(targetPath) && fs.statSync(targetPath).isDirectory()) {
        targetPath = path.join(targetPath, "index.ts");
      }
      return nextResolve(pathToFileURL(targetPath).href, context);
    }
    return nextResolve(specifier, context);
  },
});
