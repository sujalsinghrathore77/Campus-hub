import {it,expect,vi,afterEach} from "vitest";
import {blankInput} from "../../data/communityFixtures";
import {readEditorRecovery,keepEditorRecovery} from "./editorRecovery";
afterEach(()=>vi.unstubAllGlobals());
it("never accesses recovery storage in demo mode",()=>{
  const storage={getItem:vi.fn(()=>{throw Error("unavailable");}),setItem:vi.fn(),removeItem:vi.fn()};
  expect(readEditorRecovery("draft",false,storage)).toBeNull();
  keepEditorRecovery("draft",blankInput(),true,false,storage);
  expect(storage.getItem).not.toHaveBeenCalled();expect(storage.setItem).not.toHaveBeenCalled();
});
it("recovers recognised input and rejects wrong primitive types",()=>{
  const storage={getItem:()=>JSON.stringify({title:"Kept title",capacity:24,description:7})};
  expect(readEditorRecovery("draft",true,storage)).toMatchObject({title:"Kept title",capacity:24,description:""});
});
it("storage failures leave the form input unchanged and never report a save",()=>{
  const input={...blankInput(),title:"Unsaved text"};
  const storage={setItem:()=>{throw Error("quota");},removeItem:()=>{throw Error("blocked");},getItem:()=>"{broken"};
  expect(()=>keepEditorRecovery("draft",input,true,true,storage)).not.toThrow();
  expect(input.title).toBe("Unsaved text");
  expect(readEditorRecovery("draft",true,storage)).toBeNull();
});
