import "server-only";
import {createHash} from "node:crypto";
import {accessCatalog,toolDescriptors} from "@/lib/mcp/tools";
import {requirements} from "@/lib/protocol/access";
import {listSkills} from "./catalog";
import {canonical,contract,type AssignmentBook} from "../../../integrations/fabric1/assignment.mjs";

const hash=(value:string)=>createHash("sha256").update(value).digest("hex");

/** Same source as MCP discovery and the downloaded skills. Only public metadata. */
export function assignmentBook():AssignmentBook{
  const descriptors=toolDescriptors();
  return {
    skills:Object.fromEntries(listSkills().map(skill=>[skill.name,{
      tools:skill.tools,description:skill.description,proof:hash(canonical(skill))
    }])),
    tools:Object.fromEntries(accessCatalog().map((tool,i)=>[tool.name,{
      effect:tool.effect,needs:requirements(tool),bytes:tool.bytes,proof:hash(contract(descriptors[i]))
    }]))
  };
}
