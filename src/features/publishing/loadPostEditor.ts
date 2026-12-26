let editor: typeof import("./PostEditor")["PostEditor"] | undefined;
let pending: Promise<{default:typeof import("./PostEditor")["PostEditor"]}> | undefined;

export function loadPostEditor() {
  return pending ??= import("./PostEditor").then(module=>{
    editor=module.PostEditor;
    return {default:editor};
  }).catch(error=>{
    pending=undefined;
    throw error;
  });
}
export const readyPostEditor=()=>editor;
