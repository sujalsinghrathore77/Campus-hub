import {assetUrl} from "../config/staticDemo";
/** The bundled sample is fetched here; editor screens do not issue network calls. */
export async function samplePosterFile() {
  const response=await fetch(assetUrl("srujana-historical-sample.jpeg"));
  if(!response.ok)throw new Error("Sample poster is unavailable.");
  return new File([await response.blob()],"srujana-historical-sample.jpeg",{type:"image/jpeg"});
}
