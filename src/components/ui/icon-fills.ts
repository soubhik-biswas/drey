import type { IconName } from "./icon-names";

const SHIELD = "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z";
const FOLDER = "M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9L9.6 3.9A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z";
const FRAME = "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z";

// The closed part of each outline, drawn as a soft fill behind it.
export const ICON_FILL: Partial<Record<IconName, string>> = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  files: FOLDER,
  folder: FOLDER,
  shared: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2z",
  star: "m12 2.8 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.6l-5.8 3.1 1.1-6.5L2.6 9.6l6.5-.9z",
  tag: "M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z",
  trash: "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6z",
  photos: FRAME,
  image: FRAME,
  sparkle: "M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z",
  "pin-map": "M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0z",
  album: "M4 4h16v16H4z",
  share: "M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8z",
  group: "M10 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM18 21a8 8 0 0 0-16 0z",
  "shield-check": SHIELD,
  vault: SHIELD,
  backup: "M17.5 19H9a7 7 0 1 1 6.7-9h1.8a4.5 4.5 0 1 1 0 9z",
  broom: "M14.6 12.6c.8.8.9 2.1.2 3L10.5 21H3l4.3-4.3c.9-.7 2.2-.6 3 .2z",
  coin: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z",
  hourglass: "M7 2v4.2a2 2 0 0 0 .6 1.4L12 12l4.4-4.4a2 2 0 0 0 .6-1.4V2zM17 22v-4.2a2 2 0 0 0-.6-1.4L12 12l-4.4 4.4a2 2 0 0 0-.6 1.4V22z",
  activity: "M22 12h-4l-3 9L9 3l-3 9H2z",
  settings: "M2 12h4v4H2zM10 6h4v4h-4zM18 14h4v4h-4z",
  drive: "M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z",
};
