#!/usr/bin/env node
import {createJiti} from "jiti";
const {checkPackage} = createJiti(import.meta.url)("./server-package.ts");
try {
  const result=checkPackage();
  console.log(JSON.stringify(result,null,2));
  if(!result.ok) process.exitCode=1;
} catch {
  console.error("Build the app first. Complete Next.js server manifests and source skills are required.");
  process.exitCode=1;
}
