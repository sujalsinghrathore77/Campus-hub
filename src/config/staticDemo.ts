declare const __CAMPUS_STATIC_BUILD__: {
  base: string;
  date: string;
  commit: string;
};
export const staticBuild =
  typeof __CAMPUS_STATIC_BUILD__ === "undefined"
    ? null
    : __CAMPUS_STATIC_BUILD__;
export const demoPrefix = staticBuild
  ? "campusevent.static:" + staticBuild.base + "|"
  : "";
export const assetUrl = (name: string) => (staticBuild?.base ?? "/") + name;
