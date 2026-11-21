import { route } from "../http";
import { requireUser } from "@/lib/access";
import { badRequest } from "@/lib/errors";
import { memoryDay, memoryYear, setMemoriesOff, setMemoryHidden } from "@/lib/memories";

route("POST", "/memories/hide", (ctx) => {
  const user = requireUser(ctx.principal);
  const date = typeof ctx.body.date === "string" ? ctx.body.date : "";
  const day = memoryDay(date);
  const year = memoryYear(ctx.body.year, date);
  const hidden = ctx.body.hidden ?? true;
  if (typeof hidden !== "boolean") throw badRequest("Say whether the memory is hidden with true or false.");
  setMemoryHidden(user.id, day, year, hidden);
  return { date, year, hidden };
});

route("PATCH", "/memories/settings", (ctx) => {
  const user = requireUser(ctx.principal);
  if (typeof ctx.body.on !== "boolean") throw badRequest("Say whether memories are on with true or false.");
  setMemoriesOff(user.id, !ctx.body.on);
  return { on: ctx.body.on };
});
