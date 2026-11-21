import { route } from "../http";
import { requireOwner } from "@/lib/access";
import { changeFolderRule, listFolderRules, removeFolderRule, setFolderRule } from "@/lib/notification-folders";

route("GET", "/notifications/folders", (ctx) => ({ folders: listFolderRules(requireOwner(ctx.principal)) }));

route("POST", "/notifications/folders", (ctx) => {
  const user = requireOwner(ctx.principal);
  const id = setFolderRule(user, { bucket: ctx.body.bucket, folder: ctx.body.folder, mode: ctx.body.mode });
  return { id, folders: listFolderRules(user) };
});

route("PATCH", "/notifications/folders/:id", (ctx) => {
  const user = requireOwner(ctx.principal);
  changeFolderRule(user, Number(ctx.params.id), ctx.body.mode);
  return { folders: listFolderRules(user) };
});

route("DELETE", "/notifications/folders/:id", (ctx) => {
  const user = requireOwner(ctx.principal);
  removeFolderRule(user, Number(ctx.params.id));
  return { folders: listFolderRules(user) };
});
