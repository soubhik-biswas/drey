import { route } from "../http";
import { requireUser } from "@/lib/access";
import { dismissSuggestion, getHomeLayout, hideGettingStarted, homeData, resetHomeLayout, saveHomeLayout } from "@/lib/home";

route("GET", "/home", (ctx) => homeData(ctx.principal, requireUser(ctx.principal)));

route("GET", "/home/layout", (ctx) => ({ layout: getHomeLayout(requireUser(ctx.principal)) }));

route("PUT", "/home/layout", (ctx) => ({ layout: saveHomeLayout(requireUser(ctx.principal), { order: ctx.body.order, hidden: ctx.body.hidden }) }));

route("DELETE", "/home/layout", (ctx) => ({ layout: resetHomeLayout(requireUser(ctx.principal)) }));

route("POST", "/home/suggestion/dismiss", (ctx) => {
  const user = requireUser(ctx.principal);
  return { suggestion: dismissSuggestion(ctx.principal, user, ctx.body.id) };
});

route("POST", "/home/getting-started/hide", (ctx) => {
  hideGettingStarted(requireUser(ctx.principal));
  return { started: null };
});
