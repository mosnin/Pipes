"use client";
import {SurfaceButton} from "@/components/ui/button";
import {Checkmark,TaskList} from "@/components/ui/icon";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuGroup,
  DropdownMenuLabel, DropdownMenuItem
} from "@/components/ui/dropdown-menu";
import {useStudio,type Mode} from "./context";

const sections=[
  ["Structure",[["Map","Explore nested systems"],["Structure","Trace dependencies"],["Schematic","Connect parts"],["Matrix","Check interfaces"]]],
  ["Behavior",[["Feedback","Inspect loops"],["Balance","Trace flows"],["States","Check event sequences"],["Behavior","Explore changes over time"]]],
  ["Evaluation",[["Checks","Run experiments"],["Review","Compare versions"],["Source","Edit the model"]]]
] as const;

export function ViewMenu({active}:{active:Mode}){
  const {change}=useStudio();
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <SurfaceButton className="st-view-menu" type="button" surface="icon" aria-label="All system views" title="All system views">
        <TaskList/>
      </SurfaceButton>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" studioTools outline collisionPadding={10}>
      {sections.map(([title,items])=><DropdownMenuGroup key={title}>
        <DropdownMenuLabel>{title}</DropdownMenuLabel>
        {items.map(([name,action])=><DropdownMenuItem key={name} textValue={name} onSelect={()=>change(name)}>
          <span className="st-tool-name">{name}</span><span className="st-tool-action">{action}</span>
          {active===name&&<Checkmark/>}
        </DropdownMenuItem>)}
      </DropdownMenuGroup>)}
    </DropdownMenuContent>
  </DropdownMenu>;
}
