import React from "react";

const paths = {
  account: "M20 21v-2a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  sidebar: "M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM9 4v16",
  focus: "M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM14 4v16m3-12h1m-1 3h1",
  search: "M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0ZM15.3 15.3 21 21",
  plus: "M5 12h14M12 5v14",
  minus: "M5 12h14",
  expand: "M9 4H4v5m11-5h5v5m0 6v5h-5M4 15v5h5",
  close: "m6 6 12 12M6 18 18 6",
  check: "m4 12 5 5L20 6",
  send: "M12 20V4M5 11l7-7 7 7",
  down: "m6 9 6 6 6-6",
  latest: "M12 4v16m-7-7 7 7 7-7",
  locate: "M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM12 2v4m0 12v4M2 12h4m12 0h4m-9 0a1 1 0 1 1-2 0 1 1 0 1 1 2 0Z",
  activity: "M4 9a8.5 8.5 0 1 1 .2 7M4 4v5h5m3-2v5l3 2",
  draft: "M13 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8M10 14l1-4 7-7 3 3-7 7-4 1Z",
  rename: "m4 16 12-12 4 4L8 20l-5 1 1-5Zm10-10 4 4",
  branch: "M8 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm0 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM6 8v8m14-10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm-2 2c0 7-12 1-12 8",
  link: "m10 14 4-4m-6 1-3 3a4 4 0 0 0 5 6l4-4m2-3 3-3a4 4 0 0 0-5-6l-4 4",
  artifact: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  topic: "M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 3 1-3a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z",
  workspace: "M3 6a1 1 0 0 1 1-1h6l2 2h8a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z",
};

export function Icon({ name, size = 16 }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  );
}

export const modifier = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";
